import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

process.env.PGLITE_DIR = "memory";
process.env.SONG_FILES_DIR = mkdtempSync(path.join(tmpdir(), "songs-"));
delete process.env.DATABASE_URL;
const repo = await import("@/lib/server/songs");
const files = await import("@/lib/server/files");
const { db } = await import("@/lib/server/db");

const xml = '<?xml version="1.0"?><score-partwise><part id="P1"/></score-partwise>';
const base = { title: " Mein Lied ", composer: "", source: "musicxml", xml };
const key = "songs/11111111-1111-4111-8111-111111111111.pdf";

describe("Songs speichern", () => {
  it("prüft die Eingaben", () => {
    expect(repo.validateSong({ ...base, title: "  " })).toBeNull();
    expect(repo.validateSong({ ...base, xml: "<html/>" })).toBeNull();
    expect(repo.validateSong({ ...base, source: "pdf", file: { key: "../geheim", name: "a.pdf" } })).toBeNull();
    expect(repo.validateSong({ ...base, source: "pdf" })).toBeNull();
    expect(repo.validateSong(base)).toMatchObject({ title: "Mein Lied", composer: null });
  });

  it("legt an, listet ohne Noten, ändert und löscht", async () => {
    const s = await repo.createSong(repo.validateSong(base)!);
    expect(s).toMatchObject({ title: "Mein Lied", settings: { tempo: 100, rh: true, lh: true }, xml });
    const [l] = await repo.listSongs();
    expect(l.id).toBe(s.id);
    expect(l).not.toHaveProperty("xml");

    await repo.updateSong(s.id, repo.validatePatch({ title: "Neu", settings: { tempo: 60, rh: false, lh: true } })!);
    await repo.updateSong(s.id, repo.validatePatch({ xml: xml.replace("P1", "P2") })!);
    expect(await repo.getSong(s.id)).toMatchObject({ title: "Neu", settings: { tempo: 60, rh: false }, xml: xml.replace("P1", "P2") });

    expect(repo.validatePatch({ title: "" })).toBeNull();
    expect(repo.validatePatch({ settings: { tempo: 999, rh: true, lh: true } })?.settings?.tempo).toBe(150);
    expect(repo.validatePatch({})).toBeNull();

    expect(await repo.deleteSong(s.id)).toBe(true);
    expect(await repo.getSong(s.id)).toBeNull();
    expect(await repo.deleteSong(s.id)).toBe(false);
    expect(await repo.updateSong(s.id, { title: "x" })).toBe(false);
  });

  it("löscht mit dem Song auch die Originaldatei", async () => {
    await files.saveLocal(key, new Uint8Array([1, 2, 3]));
    const s = await repo.createSong(
      repo.validateSong({ ...base, source: "pdf", file: { key, name: "lied.pdf" }, systems: [{ page: 0, system: 0, from: 0, to: 3, legible: false }] })!,
    );
    expect(s.systems).toEqual([{ page: 0, system: 0, from: 0, to: 3, legible: false }]);
    expect(new Uint8Array(await new Response(await files.openFile(key)).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    // in Gebrauch: Aufräumen nach abgebrochenem Hochladen darf sie nicht treffen
    expect(await repo.discardUpload(key)).toBe(false);
    await repo.deleteSong(s.id);
    expect(await files.openFile(key)).toBeNull();
  });

  const pdf = (title: string, k: string) => repo.validateSong({ ...base, title, source: "pdf", file: { key: k, name: "lied.pdf" }, systems: [{ page: 0, system: 0, from: 0, to: 3, legible: true, incomplete: true }] })!;

  it("legt einen Song mit derselben Datei nur einmal an, auch bei gleichzeitigem Senden", async () => {
    const k = "songs/22222222-2222-4222-8222-222222222222.pdf";
    const first = await repo.createSong(pdf("Mit Tippfeler", k));
    const again = await repo.createSong(pdf("Mit Tippfehler", k));
    expect(again.id).toBe(first.id);
    expect(again.title).toBe("Mit Tippfehler");
    expect(again.systems[0].incomplete).toBe(true);
    const k2 = k.replaceAll("2", "3");
    const both = await Promise.all([repo.createSong(pdf("Zugleich", k2)), repo.createSong(pdf("Zugleich", k2))]);
    expect(both[0].id).toBe(both[1].id);
    expect((await repo.listSongs()).filter((s) => s.title === "Zugleich")).toHaveLength(1);
  });

  it("behält die Originaldatei, solange ein anderer Song sie nutzt", async () => {
    // Doppelte Einträge aus der Zeit, als das Anlegen sie noch zuließ
    const k = "songs/44444444-4444-4444-8444-444444444444.pdf";
    await files.saveLocal(k, new Uint8Array([1]));
    const a = await repo.createSong(pdf("Doppelt", k));
    const q = await db();
    const [{ id }] = await q("insert into songs (title, source, xml, file_key) select title, source, xml, file_key from songs where id = $1::bigint returning id::float8 as id", [a.id]);
    await repo.deleteSong(a.id);
    expect(await files.openFile(k)).not.toBeNull();
    await repo.deleteSong(Number(id));
    expect(await files.openFile(k)).toBeNull();
  });

  it("verlangt auf Vercel einen Blob-Speicher", () => {
    process.env.VERCEL = "1";
    expect(files.storageMode()).toBe("missing");
    process.env.BLOB_STORE_ID = "store_x";
    expect(files.storageMode()).toBe("blob");
    delete process.env.VERCEL;
    delete process.env.BLOB_STORE_ID;
    expect(files.storageMode()).toBe("local");
  });
});
