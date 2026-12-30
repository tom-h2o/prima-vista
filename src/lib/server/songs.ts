import "server-only";
import { clampTempo, DEFAULT_SONG_SETTINGS, type PlayedHands, type Song, type SongInfo, type SongSettings } from "../types";
import type { SystemRange } from "../songs/transcript";
import { db } from "./db";
import { isFileKey, removeFile } from "./files";

const MAX_XML = 4_000_000;

export interface NewSong {
  title: string;
  composer: string | null;
  source: "musicxml" | "pdf";
  xml: string;
  systems: SystemRange[];
  file: { key: string; name: string } | null;
}
export interface SongPatch {
  title?: string;
  composer?: string | null;
  xml?: string;
  settings?: SongSettings;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : "");
const isXml = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_XML && v.includes("<score-partwise");

function readSystems(v: unknown): SystemRange[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).flatMap((s) => {
    const n = [s.page, s.system, s.from, s.to].map(Number);
    return n.every((x) => Number.isInteger(x) && x >= 0) ? [{ page: n[0], system: n[1], from: n[2], to: n[3], legible: s.legible !== false, ...(s.incomplete === true && { incomplete: true }) }] : [];
  });
}

export function validateSong(v: unknown): NewSong | null {
  if (!isObj(v) || !isXml(v.xml)) return null;
  const title = line(v.title);
  if (!title || (v.source !== "musicxml" && v.source !== "pdf")) return null;
  let file: NewSong["file"] = null;
  if (v.source === "pdf") {
    if (!isObj(v.file) || !isFileKey(v.file.key)) return null;
    file = { key: v.file.key, name: line(v.file.name) || "Noten.pdf" };
  }
  return { title, composer: line(v.composer) || null, source: v.source, xml: v.xml, systems: readSystems(v.systems), file };
}

function readSettings(v: unknown): SongSettings {
  const s = isObj(v) ? v : {};
  const tempo = Number(s.tempo);
  return {
    tempo: Number.isFinite(tempo) && s.tempo != null ? clampTempo(tempo) : DEFAULT_SONG_SETTINGS.tempo,
    rh: s.rh !== false,
    lh: s.lh !== false,
    accompany: s.accompany !== false,
  };
}

export function validatePatch(v: unknown): SongPatch | null {
  if (!isObj(v)) return null;
  const out: SongPatch = {};
  if ("title" in v) {
    out.title = line(v.title);
    if (!out.title) return null;
  }
  if ("composer" in v) out.composer = line(v.composer) || null;
  if ("xml" in v) {
    if (!isXml(v.xml)) return null;
    out.xml = v.xml;
  }
  if ("settings" in v) {
    if (!isObj(v.settings)) return null;
    out.settings = readSettings(v.settings);
  }
  return Object.keys(out).length ? out : null;
}

const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const INFO = `id::float8 as id, title, composer, source, settings, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created`;

/** Letztes und bestes Ergebnis je Song und Hand, nur aus ganzen Durchgängen */
async function results(songId: number | null): Promise<Map<number, SongInfo["results"]>> {
  const q = await db();
  const rows = await q(
    `select distinct on (song_id, hands) song_id::float8 as song, hands, percent, spots,
            max(percent) over (partition by song_id, hands) as best
       from song_runs where percent is not null and ($1::bigint is null or song_id = $1::bigint)
      order by song_id, hands, id desc`,
    [songId],
  );
  const out = new Map<number, SongInfo["results"]>();
  for (const r of rows) {
    const song = Number(r.song);
    out.set(song, { ...out.get(song), [r.hands as PlayedHands]: { last: Number(r.percent), best: Number(r.best), spots: json(r.spots) } });
  }
  return out;
}

function info(r: Record<string, unknown>, res: Map<number, SongInfo["results"]>): SongInfo {
  return {
    id: Number(r.id),
    title: String(r.title),
    composer: r.composer === null ? null : String(r.composer),
    source: r.source === "pdf" ? "pdf" : "musicxml",
    createdAt: String(r.created),
    settings: readSettings(json(r.settings)),
    results: res.get(Number(r.id)) ?? {},
  };
}

export async function listSongs(): Promise<SongInfo[]> {
  const q = await db();
  const [rows, res] = await Promise.all([q(`select ${INFO} from songs order by lower(title), id`), results(null)]);
  return rows.map((r) => info(r, res));
}

export async function getSong(id: number): Promise<Song | null> {
  const q = await db();
  const [r] = await q(`select ${INFO}, xml, systems, file_key from songs where id = $1::bigint`, [id]);
  return r ? { ...info(r, await results(id)), xml: String(r.xml), systems: readSystems(json(r.systems)), hasFile: r.file_key !== null } : null;
}

export async function songFile(id: number): Promise<string | null> {
  const q = await db();
  const [r] = await q("select file_key from songs where id = $1::bigint", [id]);
  return (r?.file_key as string | null) ?? null;
}

/** Eine Originaldatei gehört zu genau einem Song: Kommt dieselbe noch einmal, war beim ersten Mal nur die Antwort verloren. */
export async function createSong(s: NewSong): Promise<Song> {
  const q = await db();
  const insert = `insert into songs (title, composer, source, xml, systems, file_key, file_name)
     select $1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::text, $7::text`;
  const params = [s.title, s.composer, s.source, s.xml, JSON.stringify(s.systems), s.file?.key ?? null, s.file?.name ?? null];
  if (!s.file) {
    const [r] = await q(`${insert} returning id::float8 as id`, params);
    return (await getSong(Number(r.id)))!;
  }
  await q.atomic([
    // Gleichzeitige Versuche mit derselben Datei warten aufeinander
    ["select pg_advisory_xact_lock(hashtext($1::text))", [s.file.key]],
    ["update songs set title = $2::text, composer = $3::text where file_key = $1::text", [s.file.key, s.title, s.composer]],
    [`${insert} where not exists (select 1 from songs where file_key = $6::text)`, params],
  ]);
  const [r] = await q("select id::float8 as id from songs where file_key = $1::text order by id limit 1", [s.file.key]);
  return (await getSong(Number(r.id)))!;
}

export async function updateSong(id: number, p: SongPatch): Promise<boolean> {
  const q = await db();
  const rows = await q(
    `update songs set title = coalesce($2::text, title),
                      composer = case when $3::boolean then $4::text else composer end,
                      xml = coalesce($5::text, xml),
                      settings = coalesce($6::jsonb, settings)
      where id = $1::bigint returning id::float8 as id`,
    [id, p.title ?? null, p.composer !== undefined, p.composer ?? null, p.xml ?? null, p.settings ? JSON.stringify(p.settings) : null],
  );
  return rows.length > 0;
}

export async function deleteSong(id: number): Promise<boolean> {
  const q = await db();
  const [r] = await q("delete from songs where id = $1::bigint returning file_key", [id]);
  if (!r) return false;
  // Der Song ist weg, auch wenn die Datei gerade nicht gelöscht werden kann. Nutzt sie noch ein anderer, bleibt sie.
  if (r.file_key) await discardUpload(String(r.file_key)).catch((e) => console.error("Originaldatei nicht gelöscht:", e));
  return true;
}

/** Räumt eine hochgeladene Datei weg, die zu keinem Song (mehr) gehört. */
export async function discardUpload(key: string): Promise<boolean> {
  const q = await db();
  const [used] = await q("select 1 as x from songs where file_key = $1::text", [key]);
  if (used) return false;
  await removeFile(key);
  return true;
}
