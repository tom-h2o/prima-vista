import "server-only";
import { db, type Statement } from "./db";
import { statStep } from "../adaptive";
import { computeStreak, bestStreak, addDays } from "../dates";
import { getLevel, itemKey, MAX_LEVEL, UNLOCK_THRESHOLD, FIXED_COUNT } from "../levels";
import type { Clef } from "../notes";
import {
  DEFAULT_SETTINGS,
  type AppState,
  type NoteStat,
  type RoundInput,
  type RoundResult,
  type Settings,
  type StatsSummary,
} from "../types";

interface Progress {
  unlockedLevel: number;
  records: Record<string, number>;
  settings: Settings;
}

function parseJson<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
}

async function getProgress(): Promise<Progress> {
  const q = await db();
  const [row] = await q("select unlocked_level::int as u, records, settings from progress where id = 1");
  return {
    unlockedLevel: Number(row?.u ?? 1),
    records: parseJson(row?.records, {}),
    settings: { ...DEFAULT_SETTINGS, ...parseJson<Partial<Settings>>(row?.settings, {}) },
  };
}

async function getNoteStats(): Promise<NoteStat[]> {
  const q = await db();
  const rows = await q(
    `select clef, note::int as note, attempts::int as attempts, correct::int as correct,
            total_time_ms::float8 as total, error_avg::float8 as err, time_avg::float8 as tavg
       from note_stats`,
  );
  return rows.map((r) => ({
    clef: r.clef as Clef,
    midi: Number(r.note),
    attempts: Number(r.attempts),
    correct: Number(r.correct),
    totalTimeMs: Number(r.total),
    errorAvg: Number(r.err),
    timeAvg: Number(r.tavg),
  }));
}

interface Daily {
  practiceMs: Map<string, number>;
  /** Tage, an denen das damals gültige Tagesziel erreicht wurde */
  reached: Set<string>;
}

async function getDaily(): Promise<Daily> {
  const q = await db();
  const rows = await q("select local_date::text as d, practice_ms::float8 as ms, goal_ms::float8 as goal from daily");
  return {
    practiceMs: new Map(rows.map((r) => [String(r.d), Number(r.ms)])),
    reached: new Set(rows.filter((r) => r.goal != null && Number(r.ms) >= Number(r.goal)).map((r) => String(r.d))),
  };
}

const goalMsOf = (settings: Settings) => settings.dailyGoalMinutes * 60_000;

export function isValidDate(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export async function getState(today: string): Promise<AppState> {
  const [progress, noteStats, daily] = await Promise.all([getProgress(), getNoteStats(), getDaily()]);
  return {
    settings: progress.settings,
    unlockedLevel: progress.unlockedLevel,
    records: progress.records,
    noteStats,
    todayMs: daily.practiceMs.get(today) ?? 0,
    streak: computeStreak(daily.reached, today),
  };
}

/** Speichert nur die geänderten Werte. Ein neues Tagesziel gilt ab `today`; frühere Tage behalten ihr Ziel. */
export async function saveSettings(patch: Partial<Settings>, today?: string): Promise<Settings> {
  const next: Partial<Settings> = {};
  if (typeof patch.showNoteNames === "boolean") next.showNoteNames = patch.showNoteNames;
  if (typeof patch.sound === "boolean") next.sound = patch.sound;
  if (typeof patch.dailyGoalMinutes === "number" && Number.isFinite(patch.dailyGoalMinutes)) {
    next.dailyGoalMinutes = Math.min(120, Math.max(1, Math.round(patch.dailyGoalMinutes)));
  }
  if (patch.theme === "system" || patch.theme === "light" || patch.theme === "dark") next.theme = patch.theme;
  const statements: Statement[] = [["update progress set settings = settings || $1::jsonb where id = 1", [JSON.stringify(next)]]];
  if (next.dailyGoalMinutes !== undefined && today) {
    // Ein heute schon erreichtes Ziel bleibt erreicht
    statements.push([
      "update daily set goal_ms = $1 where local_date = $2::date and (goal_ms is null or practice_ms < goal_ms)",
      [next.dailyGoalMinutes * 60_000, today],
    ]);
  }
  await (await db()).atomic(statements);
  return (await getProgress()).settings;
}

export function validateRound(body: unknown): RoundInput | null {
  if (!body || typeof body !== "object") return null;
  const r = body as Record<string, unknown>;
  if (r.mode !== "count" && r.mode !== "timed") return null;
  const level = Number(r.level);
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return null;
  if (!isValidDate(r.localDate)) return null;
  if (r.id !== undefined && (typeof r.id !== "string" || !/^[\w-]{8,64}$/.test(r.id))) return null;
  if (!Array.isArray(r.answers) || r.answers.length > 1000) return null;
  const durationMs = Math.round(Number(r.durationMs));
  if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > 3 * 3600_000) return null;
  const allowed = new Set(getLevel(level).items.map(itemKey));
  const answers = [];
  for (const a of r.answers as Record<string, unknown>[]) {
    const clef = a?.clef;
    const midi = Number(a?.midi);
    const pressed = Number(a?.pressed);
    const timeMs = Math.round(Number(a?.timeMs));
    if (clef !== "treble" && clef !== "bass") return null;
    if (!allowed.has(`${clef}:${midi}`)) return null;
    if (!Number.isInteger(pressed) || pressed < 0 || pressed > 127) return null;
    if (!Number.isFinite(timeMs) || timeMs < 0) return null;
    answers.push({ clef: clef as Clef, midi, pressed, correct: pressed === midi, timeMs: Math.min(timeMs, 600_000) });
  }
  return { id: r.id, mode: r.mode, level, durationMs, completed: r.completed === true, localDate: r.localDate, answers };
}

export const isDuplicate = (e: unknown) => (e as { code?: string } | null)?.code === "23505"; // unique_violation

/** Das Tagesziel wird pro Tag festgehalten; ein schon erreichtes Ziel bleibt erreicht */
const practiceTime = (localDate: string, ms: number, settings: Settings): Statement => [
  `insert into daily (local_date, practice_ms, goal_ms) values ($1::date, $2, $3)
   on conflict (local_date) do update set practice_ms = daily.practice_ms + excluded.practice_ms,
     goal_ms = case when daily.practice_ms >= daily.goal_ms then daily.goal_ms else excluded.goal_ms end`,
  [localDate, ms, goalMsOf(settings)],
];
/** Schritt für q.atomic(): Übungszeit an einem Tag dazuzählen */
export const addPracticeTime = async (localDate: string, ms: number) => practiceTime(localDate, ms, (await getProgress()).settings);

/**
 * Speichert eine Runde vollständig oder gar nicht. Wird dieselbe Runde (gleiche Kennung) noch einmal
 * gesendet, bleibt alles beim Alten. `today` bestimmt den Tag des zurückgegebenen Stands, denn
 * nachgesendete Runden können von einem früheren Tag sein.
 */
export async function saveRound(round: RoundInput, today: string = round.localDate): Promise<RoundResult & { state: AppState }> {
  const q = await db();
  const clientId = round.id ?? crypto.randomUUID();
  const progress = await getProgress();
  const correctCount = round.answers.filter((a) => a.correct).length;
  const previousRecord = progress.records[String(round.level)] ?? null;

  const statements: Statement[] = [
    [
      `insert into rounds (client_id, local_date, mode, level, note_count, correct_count, duration_ms, completed)
       values ($1, $2::date, $3, $4, $5, $6, $7, $8)`,
      [clientId, round.localDate, round.mode, round.level, round.answers.length, correctCount, round.durationMs, round.completed],
    ],
  ];

  if (round.answers.length > 0) {
    const values: string[] = [];
    const params: unknown[] = [clientId];
    round.answers.forEach((a, i) => {
      const o = i * 5 + 1;
      values.push(`((select id from rounds where client_id = $1), $${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5})`);
      params.push(a.clef, a.midi, a.pressed, a.correct, a.timeMs);
    });
    statements.push([`insert into answers (round_id, clef, note, pressed, correct, time_ms) values ${values.join(",")}`, params]);

    // Notenstatistik fortschreiben. Die Datenbank rechnet selbst weiter, damit gleichzeitige Runden sich nicht
    // überschreiben; die feste Reihenfolge verhindert, dass sie sich gegenseitig blockieren.
    const byNote = new Map<string, RoundInput["answers"]>();
    for (const a of round.answers) byNote.set(itemKey(a), [...(byNote.get(itemKey(a)) ?? []), a]);
    for (const key of [...byNote.keys()].sort()) {
      const mine = byNote.get(key)!;
      const { fresh, error, time } = statStep(mine[0], mine);
      statements.push([
        `insert into note_stats (clef, note, attempts, correct, total_time_ms, error_avg, time_avg)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (clef, note) do update set attempts = note_stats.attempts + excluded.attempts,
           correct = note_stats.correct + excluded.correct, total_time_ms = note_stats.total_time_ms + excluded.total_time_ms,
           error_avg = note_stats.error_avg * $8::float8 + $9::float8, time_avg = note_stats.time_avg * $10::float8 + $11::float8`,
        [fresh.clef, fresh.midi, fresh.attempts, fresh.correct, Math.round(fresh.totalTimeMs), fresh.errorAvg, fresh.timeAvg, error.keep, error.add, time.keep, time.add],
      ]);
    }
  }

  statements.push(practiceTime(round.localDate, round.durationMs, progress.settings));

  const unlockedNext =
    round.completed &&
    round.mode === "count" &&
    round.answers.length >= FIXED_COUNT &&
    correctCount / round.answers.length >= UNLOCK_THRESHOLD &&
    round.level === progress.unlockedLevel &&
    round.level < MAX_LEVEL;
  if (unlockedNext) {
    statements.push(["update progress set unlocked_level = $1 where id = 1 and unlocked_level < $1", [round.level + 1]]);
  }
  const newRecord = round.completed && round.mode === "timed" && correctCount > 0 && (previousRecord === null || correctCount > previousRecord);
  if (newRecord) {
    statements.push([
      `update progress set records = records || jsonb_build_object($1::text, $2::int)
        where id = 1 and coalesce((records->>$1::text)::int, 0) < $2::int`,
      [String(round.level), correctCount],
    ]);
  }

  try {
    await q.atomic(statements);
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    return { unlockedNext: false, newRecord: false, previousRecord, state: await getState(today) };
  }
  return { unlockedNext, newRecord, previousRecord, state: await getState(today) };
}

export async function getStats(today: string): Promise<StatsSummary> {
  const q = await db();
  const [progress, noteStats, daily] = await Promise.all([getProgress(), getNoteStats(), getDaily()]);
  const byClefRows = await q(
    `select clef, count(*)::int as n, sum(case when correct then 1 else 0 end)::int as c, avg(time_ms)::float8 as t
       from answers group by clef`,
  );
  const empty = { attempts: 0, correct: 0, avgMs: null as number | null };
  const byClef: StatsSummary["byClef"] = { treble: { ...empty }, bass: { ...empty } };
  for (const r of byClefRows) {
    byClef[r.clef as Clef] = { attempts: Number(r.n), correct: Number(r.c), avgMs: r.t == null ? null : Number(r.t) };
  }
  const totalAttempts = byClef.treble.attempts + byClef.bass.attempts;
  const totalCorrect = byClef.treble.correct + byClef.bass.correct;
  const totalTime = (byClef.treble.avgMs ?? 0) * byClef.treble.attempts + (byClef.bass.avgMs ?? 0) * byClef.bass.attempts;

  const since = addDays(today, -29);
  const historyRows = await q(
    `select r.local_date::text as d, count(a.id)::int as n,
            coalesce(sum(case when a.correct then 1 else 0 end), 0)::int as c,
            coalesce(avg(a.time_ms), 0)::float8 as t
       from rounds r left join answers a on a.round_id = r.id
      where r.local_date >= $1::date
      group by r.local_date order by r.local_date`,
    [since],
  );
  // Auch Tage, an denen nur Songs geübt wurden
  const byDay = new Map(historyRows.map((r) => [String(r.d), r]));
  const days = new Set([...byDay.keys(), ...[...daily.practiceMs].filter(([d, ms]) => d >= since && ms > 0).map(([d]) => d)]);
  const history = [...days].sort().map((date) => {
    const r = byDay.get(date);
    return { date, attempts: Number(r?.n ?? 0), correct: Number(r?.c ?? 0), avgMs: Number(r?.t ?? 0), practiceMs: daily.practiceMs.get(date) ?? 0 };
  });
  const [{ n: rounds }] = await q("select count(*)::int as n from rounds");

  const weakest = noteStats
    .filter((s) => s.attempts >= 3 && (s.errorAvg > 0.05 || s.correct < s.attempts * 0.9 || s.timeAvg > 2500))
    .sort((a, b) => b.errorAvg * 4 + b.timeAvg / 1000 - (a.errorAvg * 4 + a.timeAvg / 1000))
    .slice(0, 8);

  return {
    total: { attempts: totalAttempts, correct: totalCorrect, avgMs: totalAttempts ? totalTime / totalAttempts : null },
    byClef,
    history,
    weakest,
    records: progress.records,
    rounds: Number(rounds),
    streak: computeStreak(daily.reached, today),
    bestStreak: bestStreak(daily.reached),
  };
}
