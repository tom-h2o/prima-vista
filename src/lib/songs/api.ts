// Aufrufe der Song-Schnittstellen aus dem Browser. Fehler tragen eine anzeigbare Meldung.
import { ACCESS_TEXT, appFetch, checkAccess } from "@/lib/access";
import { AccessError } from "@/lib/pforte";
import type { Song, SongList, SongSettings } from "@/lib/types";
import type { PageResult, SystemRange } from "./transcript";

const OFFLINE = "Keine Verbindung zum Server.";

async function request(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await appFetch(path, { cache: "no-store", ...init });
  } catch (e) {
    throw new Error(e instanceof AccessError ? ACCESS_TEXT[e.reason] : OFFLINE);
  }
}
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await request(path, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? "Das hat nicht geklappt. Bitte noch einmal versuchen.");
  if (body === null) throw new Error("Die Verbindung wurde unterbrochen.");
  return body as T;
}
const send = <T>(path: string, method: string, body: unknown) =>
  call<T>(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

export const listSongs = () => call<SongList>("/api/songs");
export const getSong = (id: string) => call<Song>(`/api/songs/${id}`);
export const createSong = (s: { title: string; composer: string; source: "musicxml" | "pdf"; xml: string; systems?: SystemRange[]; file?: { key: string; name: string } }) =>
  send<Song>("/api/songs", "POST", s);
export const patchSong = (id: number, p: { title?: string; composer?: string; xml?: string; settings?: SongSettings }) => send<{ ok: true }>(`/api/songs/${id}`, "PATCH", p);
export const deleteSong = (id: number) => call<{ ok: true }>(`/api/songs/${id}`, { method: "DELETE" });

/** Das hochgeladene PDF */
export async function getOriginal(id: number): Promise<Blob> {
  const res = await request(`/api/songs/${id}/file`);
  if (!res.ok) throw new Error("Das Original konnte nicht geladen werden.");
  return res.blob().catch(() => {
    throw new Error("Die Verbindung wurde unterbrochen.");
  });
}

export async function uploadOriginal(file: File, mode: SongList["upload"]): Promise<string> {
  const key = `songs/${crypto.randomUUID()}.pdf`;
  if (mode === "blob") {
    const { uploadPresigned } = await import("@vercel/blob/client");
    try {
      // Die Bibliothek fragt selbst um Erlaubnis und kann einen abgelaufenen Zugang nicht erneuern
      await checkAccess();
      await uploadPresigned(key, file, { access: "private", handleUploadUrl: "/api/songs/upload", contentType: "application/pdf" });
    } catch (e) {
      if (e instanceof AccessError) throw new Error(ACCESS_TEXT[e.reason]);
      console.error(e);
      throw new Error("Die Datei konnte nicht hochgeladen werden.");
    }
  } else await call(`/api/songs/upload?key=${key}`, { method: "PUT", body: file });
  return key;
}
/** Räumt nach einem abgebrochenen Hochladen auf; Fehler sind hier egal. */
export const discardOriginal = (key: string) => void fetch(`/api/songs/upload?key=${key}`, { method: "DELETE", keepalive: true }).catch(() => {});

export async function recognize(images: { data: string; staves: number }[], hint: { taktart: string | null; vorzeichen: number | null }): Promise<PageResult> {
  const r = await send<{ page?: PageResult; error?: string }>("/api/songs/recognize", "POST", { images, hint });
  if (!r.page) throw new Error(r.error ?? "Die Erkennung ist fehlgeschlagen.");
  return r.page;
}
