// Ergebnis der PDF-Erkennung: Format, Prüfung und Umwandlung in MusicXML.
import { parseChord, type Spelling } from "./chords";
import { noteType, TPQ } from "./values";

export const SIGNS = [
  "wiederholung-anfang", "wiederholung-ende", "segno", "coda", "to-coda", "fine",
  "ds", "ds-al-coda", "ds-al-fine", "dc", "dc-al-coda", "dc-al-fine", "fermate",
] as const;
export type Sign = (typeof SIGNS)[number];

export interface TranscriptEvent {
  /** Klingende Tonhöhen, leer = Pause */
  p: string[];
  /** Dauer in Vierteln */
  d: number;
  /** Töne, die per Haltebogen in die nächste Note übergehen */
  gebunden: string[];
}
export interface TranscriptMeasure {
  taktart: string | null;
  rechts: TranscriptEvent[][];
  links: TranscriptEvent[][];
  schluesselRechts: "G" | "F" | null;
  schluesselLinks: "G" | "F" | null;
  klammer: number | null;
  zeichen: { art: Sign; ort: "anfang" | "ende" }[];
  akkorde: { t: string; beat: number }[];
}
export interface SystemResult {
  lesbar: boolean;
  /** Tonart: Anzahl Kreuze, Be negativ */
  vorzeichen: number;
  takte: TranscriptMeasure[];
}
export interface PageResult {
  akkordschreibweise: Spelling;
  tempo: number | null;
  systeme: SystemResult[];
  /** Es kamen nicht so viele Systeme zurück, wie Bilder gesendet wurden (setzt der Server) */
  unvollstaendig?: boolean;
}

/** Welche Takte in welchem Notensystem des Originals stehen. */
export interface SystemRange {
  page: number;
  system: number;
  from: number;
  to: number;
  legible: boolean;
  /** Auf dieser Seite können Zeilen fehlen, `system` passt dann nicht sicher zum Original */
  incomplete?: boolean;
}

const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items: unknown) => ({ type: "array", items });
const orNull = (s: Record<string, unknown>) => ({ anyOf: [s, { type: "null" }] });
const voices = arr(arr(obj({ p: arr({ type: "string" }), d: { type: "number" }, gebunden: arr({ type: "string" }) })));
const clef = orNull({ type: "string", enum: ["G", "F"] });

/** JSON-Schema für die Antwort der Erkennung */
export const PAGE_SCHEMA = obj({
  akkordschreibweise: { type: "string", enum: ["deutsch", "englisch"] },
  tempo: orNull({ type: "number" }),
  systeme: arr(
    obj({
      lesbar: { type: "boolean" },
      vorzeichen: { type: "integer" },
      takte: arr(
        obj({
          taktart: orNull({ type: "string" }),
          rechts: voices,
          links: voices,
          schluesselRechts: clef,
          schluesselLinks: clef,
          klammer: orNull({ type: "integer" }),
          zeichen: arr(obj({ art: { type: "string", enum: [...SIGNS] }, ort: { type: "string", enum: ["anfang", "ende"] } })),
          akkorde: arr(obj({ t: { type: "string" }, beat: { type: "number" } })),
        }),
      ),
    }),
  ),
});

const PITCH = /^([A-G])(##|bb|#|b)?(-?\d)$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const clefOf = (v: unknown) => (v === "G" || v === "F" ? v : null);

function readVoices(v: unknown): TranscriptEvent[][] {
  return list(v)
    .map((voice) =>
      list(voice)
        .filter(isObj)
        .map((e) => ({
          p: list(e.p).filter((x): x is string => typeof x === "string" && PITCH.test(x)),
          d: Number(e.d),
          gebunden: list(e.gebunden).filter((x): x is string => typeof x === "string" && PITCH.test(x)),
        }))
        .filter((e) => e.d > 0 && e.d <= 16),
    )
    .filter((voice) => voice.length);
}

/** Prüft eine Antwort und wirft Unlesbares weg. Wirft, wenn das Grundgerüst fehlt. */
export function readPageResult(v: unknown): PageResult {
  if (!isObj(v) || !Array.isArray(v.systeme)) throw new Error("Unerwartete Antwort der Erkennung");
  const tempo = Number(v.tempo);
  return {
    akkordschreibweise: v.akkordschreibweise === "englisch" ? "englisch" : "deutsch",
    tempo: tempo >= 20 && tempo <= 400 ? tempo : null,
    systeme: v.systeme.filter(isObj).map((s) => ({
      lesbar: s.lesbar !== false,
      vorzeichen: Math.max(-7, Math.min(7, Math.round(Number(s.vorzeichen) || 0))),
      takte: list(s.takte)
        .filter(isObj)
        .map((t) => ({
          taktart: typeof t.taktart === "string" && /^\d{1,2}\/(1|2|4|8|16)$/.test(t.taktart) ? t.taktart : null,
          rechts: readVoices(t.rechts),
          links: readVoices(t.links),
          schluesselRechts: clefOf(t.schluesselRechts),
          schluesselLinks: clefOf(t.schluesselLinks),
          klammer: Number(t.klammer) >= 1 ? Math.round(Number(t.klammer)) : null,
          zeichen: list(t.zeichen)
            .filter(isObj)
            .filter((z) => SIGNS.includes(z.art as Sign))
            .map((z) => ({ art: z.art as Sign, ort: z.ort === "anfang" ? ("anfang" as const) : ("ende" as const) })),
          akkorde: list(t.akkorde)
            .filter(isObj)
            .filter((a) => typeof a.t === "string" && a.t.trim() && Number(a.beat) >= 0)
            .map((a) => ({ t: String(a.t).trim().slice(0, 30), beat: Number(a.beat) })),
        })),
    })),
  };
}

/** 0.333 → 320 Ticks: auf den nächsten sinnvollen Notenwert runden */
function toTicks(quarters: number): number {
  for (const parts of [16, 24, 20, 28]) {
    const k = Math.round(quarters * parts);
    if (k && Math.abs(quarters - k / parts) < 0.004) return Math.round((k * TPQ) / parts);
  }
  return Math.max(1, Math.round(quarters * TPQ));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ALTER: Record<string, number> = { "#": 1, "##": 2, b: -1, bb: -2 };

interface Tone {
  step: string;
  alter: number;
  octave: number;
  midi: number;
  wantsTie: boolean;
  start: boolean;
  stop: boolean;
}
interface Ev {
  at: number;
  ticks: number;
  tones: Tone[];
}

function tone(name: string, wantsTie: boolean): Tone {
  const m = PITCH.exec(name)!;
  const alter = ALTER[m[2] ?? ""] ?? 0;
  const octave = Number(m[3]);
  return { step: m[1], alter, octave, midi: (octave + 1) * 12 + STEP[m[1]] + alter, wantsTie, start: false, stop: false };
}

/** Triolen und Ähnliches: Verhältnis und gedruckter Notenwert */
function tuplet(ticks: number): { actual: number; normal: number; type: string; dots: number } | null {
  if (noteType(ticks)) return null;
  for (const [actual, normal] of [[3, 2], [5, 4], [7, 4]]) {
    const t = noteType((ticks * actual) / normal);
    if (t) return { actual, normal, ...t };
  }
  return null;
}

function voiceXml(events: Ev[], voice: number, staff: number): string {
  let open = 0;
  return events
    .map((e, i) => {
      const plain = noteType(e.ticks);
      const tup = tuplet(e.ticks);
      let mark = "";
      if (tup) {
        const begins = open === 0;
        open += e.ticks;
        const next = events[i + 1];
        const ends = open % (TPQ / 4) === 0 || !next || !tuplet(next.ticks);
        mark = (begins ? '<tuplet type="start" bracket="no"/>' : "") + (ends ? '<tuplet type="stop"/>' : "");
        if (ends) open = 0;
      } else open = 0;
      const t = plain ?? tup;
      const shape =
        (t ? `<type>${t.type}</type>${"<dot/>".repeat(t.dots)}` : "") +
        (tup ? `<time-modification><actual-notes>${tup.actual}</actual-notes><normal-notes>${tup.normal}</normal-notes></time-modification>` : "");
      const tones: (Tone | null)[] = e.tones.length ? e.tones : [null];
      return tones
        .map((n, k) => {
          const ties = n ? [n.stop && "stop", n.start && "start"].filter(Boolean) : [];
          const notations = ties.map((x) => `<tied type="${x}"/>`).join("") + (k === 0 ? mark : "");
          return (
            `<note>${k ? "<chord/>" : ""}` +
            (n ? `<pitch><step>${n.step}</step>${n.alter ? `<alter>${n.alter}</alter>` : ""}<octave>${n.octave}</octave></pitch>` : "<rest/>") +
            `<duration>${e.ticks}</duration>${ties.map((x) => `<tie type="${x}"/>`).join("")}<voice>${voice}</voice>${shape}<staff>${staff}</staff>` +
            `${notations ? `<notations>${notations}</notations>` : ""}</note>`
          );
        })
        .join("");
    })
    .join("");
}

const WORDS: Partial<Record<Sign, string>> = {
  "to-coda": "To Coda", fine: "Fine", ds: "D.S.", "ds-al-coda": "D.S. al Coda", "ds-al-fine": "D.S. al Fine",
  dc: "D.C.", "dc-al-coda": "D.C. al Coda", "dc-al-fine": "D.C. al Fine",
};
const direction = (inner: string, sound = "") =>
  `<direction placement="above"><direction-type>${inner}</direction-type><staff>1</staff>${sound}</direction>`;

function signXml(sign: Sign): string {
  if (sign === "segno" || sign === "coda") return direction(`<${sign}/>`);
  return WORDS[sign] ? direction(`<words>${WORDS[sign]}</words>`) : "";
}

function spellingOf(pages: PageResult[]): Spelling {
  const all = pages.flatMap((p) => p.systeme.flatMap((s) => s.takte.flatMap((t) => t.akkorde.map((a) => a.t))));
  if (all.some((t) => /(^|\/)H/.test(t))) return "deutsch";
  if (all.some((t) => /(^|\/)B[b♭]/.test(t))) return "englisch";
  const english = pages.filter((p) => p.akkordschreibweise === "englisch").length;
  return english * 2 > pages.length ? "englisch" : "deutsch";
}

function harmonyXml(raw: string, spelling: Spelling): string {
  const c = parseChord(raw, spelling);
  if (!c) return "";
  const root = (tag: string, r: { step: string; alter: number }) => `<${tag}><${tag}-step>${r.step}</${tag}-step>${r.alter ? `<${tag}-alter>${r.alter}</${tag}-alter>` : ""}</${tag}>`;
  return `<harmony>${root("root", c)}<kind text="${esc(c.suffix)}">other</kind>${c.bass ? root("bass", c.bass) : ""}</harmony>`;
}

/** Setzt die Seiten zu einem Stück zusammen. */
export function buildFromPages(pages: PageResult[]): { xml: string; systems: SystemRange[] } {
  const spelling = spellingOf(pages);
  const systems: SystemRange[] = [];
  const measures: { t: TranscriptMeasure; key: number }[] = [];
  pages.forEach((p, page) =>
    p.systeme.forEach((s, system) => {
      if (!s.takte.length) return;
      systems.push({ page, system, from: measures.length, to: measures.length + s.takte.length - 1, legible: s.lesbar, ...(p.unvollstaendig && { incomplete: true }) });
      for (const t of s.takte) measures.push({ t, key: s.vorzeichen });
    }),
  );
  if (!measures.length) throw new Error("Auf den Seiten wurden keine Noten gefunden.");

  // Töne mit Einsatz im Stück, damit Haltebögen nur zu echten Nachbarn führen
  let nominal = 4 * TPQ;
  let start = 0;
  const sounding: { rh: { at: number; end: number; n: Tone }[]; lh: { at: number; end: number; n: Tone }[] } = { rh: [], lh: [] };
  const laid = measures.map(({ t }) => {
    if (t.taktart) {
      const [a, b] = t.taktart.split("/").map(Number);
      nominal = (a * 4 * TPQ) / b;
    }
    let length = 0;
    const lay = (voices: TranscriptEvent[][], hand: "rh" | "lh") =>
      voices.map((voice) => {
        let at = 0;
        return voice.map((e): Ev => {
          const ev = { at, ticks: toTicks(e.d), tones: e.p.map((p) => tone(p, e.gebunden.includes(p))) };
          for (const n of ev.tones) sounding[hand].push({ at: start + at, end: start + at + ev.ticks, n });
          at += ev.ticks;
          length = Math.max(length, at);
          return ev;
        });
      });
    const rh = lay(t.rechts, "rh");
    const lh = lay(t.links, "lh");
    start += length || nominal;
    return { rh, lh };
  });
  for (const hand of [sounding.rh, sounding.lh]) {
    const starts = new Map(hand.map((x) => [`${x.at}:${x.n.midi}`, x.n]));
    for (const x of hand) {
      const next = x.n.wantsTie ? starts.get(`${x.end}:${x.n.midi}`) : undefined;
      if (next) x.n.start = next.stop = true;
    }
  }

  let key: number | null = null;
  let clefs = { r: "", l: "" };
  const line = { G: 2, F: 4 };
  const body = measures.map(({ t, key: k }, i) => {
    let attrs = i === 0 ? `<divisions>${TPQ}</divisions>` : "";
    if (k !== key) attrs += `<key><fifths>${k}</fifths></key>`;
    key = k;
    const time = t.taktart ?? (i === 0 ? "4/4" : null);
    if (time) attrs += `<time><beats>${time.split("/")[0]}</beats><beat-type>${time.split("/")[1]}</beat-type></time>`;
    if (i === 0) attrs += "<staves>2</staves>";
    const r: string = t.schluesselRechts ?? (clefs.r || "G");
    const l: string = t.schluesselLinks ?? (clefs.l || "F");
    if (r !== clefs.r) attrs += `<clef number="1"><sign>${r}</sign><line>${line[r as "G" | "F"]}</line></clef>`;
    if (l !== clefs.l) attrs += `<clef number="2"><sign>${l}</sign><line>${line[l as "G" | "F"]}</line></clef>`;
    clefs = { r, l };

    const has = (s: Sign) => t.zeichen.some((z) => z.art === s);
    const opens = t.klammer !== null && measures[i - 1]?.t.klammer !== t.klammer;
    const closes = t.klammer !== null && measures[i + 1]?.t.klammer !== t.klammer;
    const left = (opens ? `<ending number="${t.klammer}" type="start"/>` : "") + (has("wiederholung-anfang") ? '<repeat direction="forward"/>' : "");
    const right =
      (has("wiederholung-ende") ? "<bar-style>light-heavy</bar-style>" : i === measures.length - 1 ? "<bar-style>light-heavy</bar-style>" : "") +
      (closes ? `<ending number="${t.klammer}" type="stop"/>` : "") +
      (has("wiederholung-ende") ? '<repeat direction="backward"/>' : "");

    let out = `<measure number="${i + 1}">`;
    if (left) out += `<barline location="left">${left}</barline>`;
    if (attrs) out += `<attributes>${attrs}</attributes>`;
    if (i === 0) {
      const bpm = pages.find((p) => p.tempo)?.tempo;
      if (bpm) out += direction(`<metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome>`, `<sound tempo="${bpm}"/>`);
    }
    for (const z of t.zeichen) if (z.ort === "anfang") out += signXml(z.art);
    let at = 0;
    const move = (to: number) => {
      if (to !== at) out += `<${to > at ? "forward" : "backup"}><duration>${Math.abs(to - at)}</duration></${to > at ? "forward" : "backup"}>`;
      at = to;
    };
    for (const a of t.akkorde) {
      const h = harmonyXml(a.t, spelling);
      if (!h) continue;
      move(toTicks(a.beat || 0) * (a.beat ? 1 : 0));
      out += h;
    }
    const write = (voices: Ev[][], first: number, staff: number) =>
      voices.forEach((v, n) => {
        move(0);
        out += voiceXml(v, first + n, staff);
        at = v.reduce((s, e) => s + e.ticks, 0);
      });
    write(laid[i].rh, 1, 1);
    write(laid[i].lh, 5, 2);
    for (const z of t.zeichen) if (z.ort === "ende") out += signXml(z.art);
    if (right) out += `<barline location="right">${right}</barline>`;
    return `${out}</measure>`;
  });
  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list><part id="P1">${body.join("")}</part></score-partwise>`,
    systems,
  };
}
