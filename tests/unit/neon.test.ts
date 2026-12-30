import { PGlite } from "@electric-sql/pglite";
import { neonConfig } from "@neondatabase/serverless";
import { expect, it } from "vitest";

// Spricht den echten Neon-Treiber an; statt des Neon-Servers antwortet PGlite über dasselbe HTTP-Format.
process.env.DATABASE_URL = "postgresql://user:pass@db.example.com/test";

const text = (v: string) => v;
const parsers = Object.fromEntries([16, 20, 21, 23, 25, 701, 1082, 1184, 3802].map((oid) => [oid, text]));
const pg = new PGlite({ serializers: { 16: String } });

// Datenbank im Stand vor client_id und goal_ms, damit auch das Nachrüsten der Spalten geprüft wird
await pg.exec(`
  create table rounds (id bigserial primary key, created_at timestamptz not null default now(), local_date date not null, mode text not null,
    level int not null, note_count int not null, correct_count int not null, duration_ms int not null, completed boolean not null);
  create table daily (local_date date primary key, practice_ms bigint not null default 0);
  insert into daily values ('2026-06-01', 300000), ('2026-06-02', 300000);
`);

interface Stmt {
  query: string;
  params: unknown[];
}
type Runner = Pick<PGlite, "query">;
async function run(on: Runner, { query, params }: Stmt) {
  const r = await on.query(query, params, { rowMode: "array", parsers });
  return { command: "", rowCount: r.rows.length, rowAsArray: true, rows: r.rows, fields: r.fields };
}
neonConfig.fetchFunction = async (_url: string, init: { body: string }) => {
  const body = JSON.parse(init.body) as Stmt | { queries: Stmt[] };
  try {
    if (!("queries" in body)) return Response.json(await run(pg, body));
    const results = await pg.transaction(async (tx) => {
      const out = [];
      for (const s of body.queries) out.push(await run(tx as unknown as Runner, s));
      return out;
    });
    return Response.json({ results });
  } catch (e) {
    const err = e as { message: string; code?: string };
    return Response.json({ message: err.message, code: err.code }, { status: 400 });
  }
};

const repo = await import("@/lib/server/repo");
const songs = await import("@/lib/server/songs");

it("speichert über den Neon-Treiber, übernimmt alte Tage und zählt Wiederholungen nur einmal", async () => {
  expect((await repo.getState("2026-06-03")).streak).toBe(2);
  const answers = Array.from({ length: 20 }, () => ({ clef: "treble", midi: 64, pressed: 64, timeMs: 900 }));
  const round = repo.validateRound({ id: "neon-runde-1", mode: "count", level: 1, durationMs: 300_000, completed: true, localDate: "2026-06-03", answers })!;
  const first = await repo.saveRound(round);
  expect(first.unlockedNext).toBe(true);
  expect(first.state).toMatchObject({ unlockedLevel: 2, todayMs: 300_000, streak: 3 });
  await Promise.all([repo.saveRound(round), repo.saveRound(round)]);
  const stats = await repo.getStats("2026-06-03");
  expect(stats.rounds).toBe(1);
  expect(stats.total).toEqual({ attempts: 20, correct: 20, avgMs: 900 });
  expect((await repo.saveSettings({ dailyGoalMinutes: 10 }, "2026-06-03")).dailyGoalMinutes).toBe(10);
  expect((await repo.getState("2026-06-03")).streak).toBe(3);
});

it("legt über den Neon-Treiber einen Song mit derselben Datei nur einmal an", async () => {
  const song = (title: string) =>
    songs.validateSong({ title, source: "pdf", xml: "<score-partwise/>", file: { key: "songs/55555555-5555-4555-8555-555555555555.pdf", name: "lied.pdf" }, systems: [{ page: 0, system: 0, from: 0, to: 1, legible: true }] })!;
  const a = await songs.createSong(song("Erster Versuch"));
  const b = await songs.createSong(song("Zweiter Versuch"));
  expect(b.id).toBe(a.id);
  expect(b).toMatchObject({ title: "Zweiter Versuch", hasFile: true, systems: [{ to: 1 }] });
  expect(await songs.listSongs()).toHaveLength(1);
});
