import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

process.env.PGLITE_DIR = "memory";
process.env.SONG_FILES_DIR = mkdtempSync(path.join(tmpdir(), "songs-"));
delete process.env.DATABASE_URL;
const repo = await import("@/lib/server/songs");
const files = await import("@/lib/server/files");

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
