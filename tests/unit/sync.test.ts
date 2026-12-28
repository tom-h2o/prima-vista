import { beforeAll, describe, expect, it } from "vitest";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;

const repo = await import("@/lib/server/repo");
const { db } = await import("@/lib/server/db");

function round(date: string, minutes: number, id?: string) {
  return repo.validateRound({
    id,
    mode: "count",
    level: 1,
    durationMs: minutes * 60_000,
    completed: false,
    localDate: date,
    answers: [{ clef: "treble", midi: 64, pressed: 64, timeMs: 900 }],
  })!;
}

// Der Start der Datenbank dauert auf langsamen Rechnern einige Sekunden
beforeAll(async () => {
  await db();
}, 30_000);

describe("Runden übertragen", () => {
  it("zählt dieselbe Runde nur einmal, auch bei gleichzeitigem Senden", async () => {
    const r = round("2026-01-10", 2, "runde-doppelt-1");
    await repo.saveRound(r);
    await repo.saveRound(r);
    const parallel = round("2026-01-10", 2, "runde-doppelt-2");
    await Promise.all([repo.saveRound(parallel), repo.saveRound(parallel)]);
    const stats = await repo.getStats("2026-01-10");
    expect(stats.rounds).toBe(2);
    expect(stats.total.attempts).toBe(2);
    expect((await repo.getState("2026-01-10")).todayMs).toBe(4 * 60_000);
  });

  it("nimmt Runden ohne Kennung weiterhin an", async () => {
    const before = (await repo.getStats("2026-01-11")).rounds;
    await repo.saveRound(round("2026-01-11", 1));
    await repo.saveRound(round("2026-01-11", 1));
    expect((await repo.getStats("2026-01-11")).rounds).toBe(before + 2);
  });

  it("liefert nach einer nachgesendeten Runde den Stand von heute", async () => {
    await repo.saveRound(round("2026-02-02", 7));
    const res = await repo.saveRound(round("2026-02-01", 1), "2026-02-02");
    expect(res.state.todayMs).toBe(7 * 60_000);
  });

  it("macht bei einem Fehler alle Schritte rückgängig", async () => {
    const q = await db();
    await expect(
      q.atomic([
        ["insert into daily (local_date, practice_ms) values ($1::date, $2)", ["2020-01-01", 5]],
        ["insert into gibt_es_nicht values (1)", []],
      ]),
    ).rejects.toThrow();
    expect(await q("select 1 from daily where local_date = '2020-01-01'")).toHaveLength(0);
  });
});

describe("Tagesziel und Serie", () => {
  it("ein höheres Ziel lässt frühere Tage gültig", async () => {
    for (const d of ["2026-03-01", "2026-03-02", "2026-03-03"]) await repo.saveRound(round(d, 5));
    await repo.saveSettings({ dailyGoalMinutes: 10 }, "2026-03-04");
    expect((await repo.getState("2026-03-04")).streak).toBe(3);
    await repo.saveRound(round("2026-03-04", 6));
    expect((await repo.getState("2026-03-04")).streak).toBe(3);
    await repo.saveRound(round("2026-03-04", 4));
    expect((await repo.getState("2026-03-04")).streak).toBe(4);
    expect((await repo.getStats("2026-03-04")).bestStreak).toBe(4);
  });

  it("ein erreichter Tag bleibt erreicht, wenn das Ziel danach steigt", async () => {
    await repo.saveSettings({ dailyGoalMinutes: 5 }, "2026-04-01");
    await repo.saveRound(round("2026-04-01", 5));
    await repo.saveSettings({ dailyGoalMinutes: 20 }, "2026-04-01");
    await repo.saveRound(round("2026-04-01", 1));
    expect((await repo.getState("2026-04-01")).streak).toBe(1);
  });

  it("ein niedrigeres Ziel gilt für heute sofort und bleibt auch morgen gültig", async () => {
    await repo.saveSettings({ dailyGoalMinutes: 20 }, "2026-05-01");
    await repo.saveRound(round("2026-05-01", 6));
    expect((await repo.getState("2026-05-01")).streak).toBe(0);
    await repo.saveSettings({ dailyGoalMinutes: 5 }, "2026-05-01");
    expect((await repo.getState("2026-05-01")).streak).toBe(1);
    expect((await repo.getState("2026-05-02")).streak).toBe(1);
  });
});

it("gleichzeitig geänderte Einstellungen überschreiben sich nicht", async () => {
  await repo.saveSettings({ sound: true, showNoteNames: false, theme: "system" });
  await Promise.all([repo.saveSettings({ sound: false }), repo.saveSettings({ showNoteNames: true }), repo.saveSettings({ theme: "dark" })]);
  expect((await repo.getState("2026-05-01")).settings).toMatchObject({ sound: false, showNoteNames: true, theme: "dark" });
});
