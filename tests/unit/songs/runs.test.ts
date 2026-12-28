import { beforeAll, describe, expect, it } from "vitest";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;
const songs = await import("@/lib/server/songs");
const runs = await import("@/lib/server/songRuns");
const repo = await import("@/lib/server/repo");
const { db } = await import("@/lib/server/db");
beforeAll(async () => {
  await db();
}, 30_000);

const xml = '<?xml version="1.0"?><score-partwise><part id="P1"/></score-partwise>';
let n = 0;
const run = (songId: number, o: object = {}) =>
  runs.validateRun({ id: `lauf-nummer-${++n}`, songId, localDate: "2026-06-01", durationMs: 60_000, hands: "rh", percent: null, spots: [], ...o })!;

describe("Ergebnisse vom Mitspielen", () => {
  it("speichert letztes und bestes Ergebnis je Hand und zählt die Zeit zum Tagesziel", async () => {
    const s = await songs.createSong(songs.validateSong({ title: "Lied", source: "musicxml", xml })!);
    expect(s.results).toEqual({});
    await runs.saveRun(run(s.id, { percent: 90, spots: [{ from: 3, to: 4 }] }));
    await runs.saveRun(run(s.id, { percent: 70, spots: [{ from: 1, to: 1 }] }));
    await runs.saveRun(run(s.id)); // nur geübt, kein ganzer Durchgang
    const res = await runs.saveRun(run(s.id, { hands: "both", percent: 40 }));
    expect(res!.state.todayMs).toBe(4 * 60_000);
    const results = { rh: { last: 70, best: 90, spots: [{ from: 1, to: 1 }] }, both: { last: 40, best: 40, spots: [] } };
    expect((await songs.getSong(s.id))!.results).toEqual(results);
    expect((await songs.listSongs())[0].results).toEqual(results);
    // Song löschen: Ergebnisse weg, Übungszeit bleibt
    await songs.deleteSong(s.id);
    expect((await repo.getState("2026-06-01")).todayMs).toBe(4 * 60_000);
  });
  it("zählt denselben Lauf nur einmal und lehnt gelöschte Songs ab", async () => {
    const s = await songs.createSong(songs.validateSong({ title: "Lied", source: "musicxml", xml })!);
    const r = run(s.id, { localDate: "2026-06-02" });
    await runs.saveRun(r);
    expect((await runs.saveRun(r))!.state.todayMs).toBe(60_000);
    await songs.deleteSong(s.id);
    expect(await runs.saveRun(run(s.id, { localDate: "2026-06-02" }))).toBeNull();
    expect((await repo.getState("2026-06-02")).todayMs).toBe(60_000);
  });
  it("zeigt in der Statistik auch Tage, an denen nur Songs geübt wurden", async () => {
    const day = (await repo.getStats("2026-06-05")).history.find((h) => h.date === "2026-06-01");
    expect(day).toMatchObject({ attempts: 0, practiceMs: 4 * 60_000 });
  });
  it("prüft die Eingaben", () => {
    expect(run(1)).toBeTruthy();
    for (const bad of [{ id: "x" }, { songId: "a" }, { localDate: "gestern" }, { durationMs: -1 }, { durationMs: 9e9 }, { hands: "fuß" }, { percent: 101 }, { percent: "80" }, { spots: [{ from: 3, to: 1 }] }, { spots: "nein" }])
      expect(run(1, bad), JSON.stringify(bad)).toBeNull();
  });
  it("merkt sich, ob die App begleitet; ältere Songs beginnen mit Begleitung", () => {
    expect(songs.validatePatch({ settings: { tempo: 80, rh: true, lh: false } })!.settings!.accompany).toBe(true);
    expect(songs.validatePatch({ settings: { tempo: 80, rh: true, lh: false, accompany: false } })!.settings!.accompany).toBe(false);
  });
});
