import "server-only";
import path from "node:path";

// Originaldateien der Songs: auf Vercel privat in Vercel Blob, lokal in einem Ordner.

export const MAX_FILE_BYTES = 30 * 1024 * 1024;
const KEY = /^songs\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.pdf$/;
export const isFileKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);

export function storageMode(): "blob" | "local" | "missing" {
  if (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN) return "blob";
  return process.env.VERCEL ? "missing" : "local";
}

const localPath = (key: string) => path.join(/*turbopackIgnore: true*/ process.env.SONG_FILES_DIR ?? ".data/files", key);

export async function saveLocal(key: string, data: Uint8Array): Promise<void> {
  const fs = await import("node:fs/promises");
  await fs.mkdir(path.dirname(localPath(key)), { recursive: true });
  await fs.writeFile(localPath(key), data);
}

export async function openFile(key: string): Promise<ReadableStream<Uint8Array> | null> {
  if (storageMode() === "blob") {
    const { get } = await import("@vercel/blob");
    const res = await get(key, { access: "private" });
    return res?.stream ?? null;
  }
  const fs = await import("node:fs/promises");
  try {
    return new Blob([new Uint8Array(await fs.readFile(localPath(key)))]).stream();
  } catch {
    return null;
  }
}

export async function removeFile(key: string): Promise<void> {
  // Vorschau und echte App teilen sich den Speicher. Der Testnutzer räumt dort nichts weg.
  if (process.env.PFORTE_TEST_USER && storageMode() === "blob") return;
  if (storageMode() === "blob") {
    const { del } = await import("@vercel/blob");
    await del(key);
    return;
  }
  const fs = await import("node:fs/promises");
  await fs.rm(localPath(key), { force: true });
}
