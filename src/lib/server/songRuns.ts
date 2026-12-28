import "server-only";
import type { AppState, SongRunInput, SongSpot } from "../types";
import { db } from "./db";
import { addPracticeTime, getState, isDuplicate, isValidDate } from "./repo";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readSpots(v: unknown): SongSpot[] | null {
  if (!Array.isArray(v) || v.length > 20) return null;
  const spots = v.map((s) => (isObj(s) ? { from: s.from as number, to: s.to as number } : { from: -1, to: -1 }));
  return spots.every((s) => Number.isInteger(s.from) && Number.isInteger(s.to) && s.from >= 0 && s.to >= s.from) ? spots : null;
}

export function validateRun(v: unknown): SongRunInput | null {
  if (!isObj(v)) return null;
  const { id, songId, localDate, durationMs, hands, percent } = v;
  if (typeof id !== "string" || !/^[\w-]{8,64}$/.test(id)) return null;
  if (typeof songId !== "number" || !Number.isSafeInteger(songId) || songId < 1) return null;
  if (!isValidDate(localDate)) return null;
  if (typeof durationMs !== "number" || !(durationMs >= 0 && durationMs <= 3 * 3600_000)) return null;
  if (hands !== "rh" && hands !== "lh" && hands !== "both") return null;
  if (percent !== null && !(typeof percent === "number" && Number.isInteger(percent) && percent >= 0 && percent <= 100)) return null;
  const spots = readSpots(v.spots);
  return spots && { id, songId, localDate, durationMs: Math.round(durationMs), hands, percent, spots };
}

/** Speichert einen Lauf und seine Übungszeit, denselben nur einmal. null = den Song gibt es nicht mehr. */
export async function saveRun(run: SongRunInput, today: string = run.localDate): Promise<{ state: AppState } | null> {
  const q = await db();
  try {
    await q.atomic([
      [
        `insert into song_runs (client_id, song_id, local_date, hands, percent, spots, duration_ms)
         values ($1::text, $2::bigint, $3::date, $4::text, $5::int, $6::jsonb, $7::int)`,
        [run.id, run.songId, run.localDate, run.hands, run.percent, JSON.stringify(run.spots), run.durationMs],
      ],
      await addPracticeTime(run.localDate, run.durationMs),
    ]);
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "23503") return null; // foreign_key_violation
    if (!isDuplicate(e)) throw e;
  }
  return { state: await getState(today) };
}
