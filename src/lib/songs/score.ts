// Aus dem MusicXML-Dokument eine einfache Liste von Noten, Takten und Zeichen machen.
import { kid, kids, measuresOf, num, parts, ScoreError, text } from "./xml";
import { TPQ } from "./values";

export { TPQ };
export const DEFAULT_BPM = 80;
export const CHECKED = "prima-vista-geprueft";

export type Hand = "rh" | "lh";

export interface ScoreNote {
  /** Stelle in noteElements() */
  index: number;
  measure: number;
  hand: Hand;
  voice: string;
  onset: number;
  duration: number;
  /** null = Pause */
  midi: number | null;
  tieStart: boolean;
  tieStop: boolean;
}

export interface Measure {
  /** Takt wie gedruckt, z. B. "12" */
  number: string;
  /** gespielte Länge in Ticks */
  length: number;
  /** Länge laut Taktart */
  nominal: number;
  beats: number;
  beatType: number;
  fifths: number;
  pickup: boolean;
  checked: boolean;
  extent: Record<Hand, number>;
  repeatStart: boolean;
  repeatEnd: number;
  ending: number[] | null;
  segno: boolean;
  /** Coda-Zeichen oder Wort „Coda“ (Einsatz in Ticks) */
  coda: number | null;
  /** ausdrückliches „To Coda“ (Einsatz in Ticks) */
  toCoda: number | null;
  fine: boolean;
  jump: { to: "segno" | "start"; al: "coda" | "fine" | null } | null;
}

export interface Tempo {
  measure: number;
  onset: number;
  bpm: number;
}

export interface Score {
  notes: ScoreNote[];
  measures: Measure[];
  tempos: Tempo[];
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const UNIT: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25 };

/** Alle Noten und Pausen mit eigener Länge, also ohne Vorschläge und Stichnoten. */
export const noteElements = (doc: Document): Element[] =>
  parts(doc).flatMap((p) => measuresOf(p).flatMap((m) => kids(m, "note").filter((n) => !kid(n, "grace") && !kid(n, "cue"))));

export function midiOf(note: Element): number | null {
  const p = kid(note, "pitch");
  if (!p) return null;
  return (num(p, "octave") + 1) * 12 + (STEP[text(p, "step")] ?? 0) + Math.round(num(p, "alter"));
}

const hasTie = (note: Element, type: string) =>
  kids(note, "tie").some((t) => t.getAttribute("type") === type) ||
  kids(note, "notations").some((n) => kids(n, "tied").some((t) => t.getAttribute("type") === type));

function emptyMeasure(number: string): Measure {
  return {
    number, length: 0, nominal: 4 * TPQ, beats: 4, beatType: 4, fifths: 0, pickup: false, checked: false,
    extent: { rh: 0, lh: 0 }, repeatStart: false, repeatEnd: 0, ending: null, segno: false, coda: null, toCoda: null, fine: false, jump: null,
  };
}

function readDirection(el: Element, onset: number, m: Measure, tempo: (bpm: number) => void) {
  const types = kids(el, "direction-type").flatMap((t) => kids(t));
  const sound = el.tagName === "sound" ? el : kid(el, "sound");
  const words = types.filter((t) => t.tagName === "words").map((t) => t.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
  if (types.some((t) => t.tagName === "segno") || sound?.getAttribute("segno")) m.segno = true;
  if (types.some((t) => t.tagName === "coda") || sound?.getAttribute("coda") || /^coda$/i.test(words)) m.coda = m.coda ?? onset;
  if (sound?.getAttribute("tocoda") || /\b(to|zur) coda\b/i.test(words)) m.toCoda = onset;
  if (sound?.getAttribute("fine") || /^fine\.?$/i.test(words)) m.fine = true;
  const dc = /\bd\.? ?c\.?(?= |$)|da capo/i.test(words) || sound?.getAttribute("dacapo") === "yes";
  const ds = /\bd\.? ?s\.?(?= |$)|dal segno/i.test(words) || !!sound?.getAttribute("dalsegno");
  if (dc || ds) m.jump = { to: ds ? "segno" : "start", al: /al coda/i.test(words) ? "coda" : /al fine/i.test(words) ? "fine" : null };

  const own = Number(sound?.getAttribute("tempo"));
  if (own > 0) return tempo(own);
  const metro = types.find((t) => t.tagName === "metronome");
  if (metro) {
    const unit = (UNIT[text(metro, "beat-unit")] ?? 1) * (kid(metro, "beat-unit-dot") ? 1.5 : 1);
    const per = parseFloat(text(metro, "per-minute").replace(/^[^\d]*/, ""));
    if (per > 0) tempo(per * unit);
  }
}

export function parseScore(doc: Document): Score {
  const notes: ScoreNote[] = [];
  const measures: Measure[] = [];
  const tempos: Tempo[] = [];
  const all = parts(doc);
  const index = new Map(noteElements(doc).map((el, i) => [el, i]));

  all.forEach((part, partNo) => {
    let div = 1;
    let beats = 4;
    let beatType = 4;
    let fifths = 0;
    measuresOf(part).forEach((el, i) => {
      const m = (measures[i] ??= emptyMeasure(el.getAttribute("number") ?? String(i + 1)));
      const ticks = (d: number) => Math.round((d * TPQ) / div);
      if (el.getAttribute("implicit") === "yes") m.pickup = true;
      if (Array.from(el.childNodes).some((n) => n.nodeType === 7 && n.nodeName === CHECKED)) m.checked = true;
      let cursor = 0;
      let chordOnset = 0;
      let end = 0;
      for (const c of kids(el)) {
        switch (c.tagName) {
          case "attributes": {
            div = num(c, "divisions") || div;
            if (kid(c, "time", "beats")) {
              beats = text(c, "time", "beats").split("+").reduce((s, b) => s + (Number(b) || 0), 0) || 4;
              beatType = num(c, "time", "beat-type") || 4;
            }
            if (kid(c, "key", "fifths")) fifths = num(c, "key", "fifths");
            break;
          }
          case "backup":
            cursor = Math.max(0, cursor - num(c, "duration"));
            break;
          case "forward":
            cursor += num(c, "duration");
            break;
          case "note": {
            const idx = index.get(c);
            const d = num(c, "duration");
            if (!kid(c, "chord")) {
              chordOnset = cursor;
              cursor += d;
            }
            const hand: Hand = all.length > 1 ? (partNo === 0 ? "rh" : "lh") : (num(c, "staff") || 1) === 1 ? "rh" : "lh";
            if (idx === undefined) {
              // Stichnoten erklingen nicht, füllen aber den Takt; Vorschlagsnoten haben keine Dauer
              m.extent[hand] = Math.max(m.extent[hand], ticks(cursor));
              end = Math.max(end, ticks(cursor));
              break;
            }
            const onset = ticks(chordOnset);
            const duration = ticks(chordOnset + d) - onset;
            notes.push({ index: idx, measure: i, hand, voice: text(c, "voice") || "1", onset, duration, midi: midiOf(c), tieStart: hasTie(c, "start"), tieStop: hasTie(c, "stop") });
            m.extent[hand] = Math.max(m.extent[hand], onset + duration);
            end = Math.max(end, onset + duration);
            break;
          }
          case "direction":
          case "sound":
            readDirection(c, ticks(cursor), m, (bpm) => {
              if (partNo === 0) tempos.push({ measure: i, onset: ticks(cursor), bpm: Math.round(bpm * 100) / 100 });
            });
            break;
          case "barline": {
            const rep = kid(c, "repeat");
            if (rep?.getAttribute("direction") === "forward") m.repeatStart = true;
            if (rep?.getAttribute("direction") === "backward") m.repeatEnd = Number(rep.getAttribute("times")) || 2;
            const e = kid(c, "ending");
            if (e?.getAttribute("type") === "start") {
              // MusicXML erlaubt eine Klammer ohne Nummer; sie gilt in jedem Durchgang
              const passes = (e.getAttribute("number") ?? "").split(/[^\d]+/).map(Number).filter(Boolean);
              if (passes.length) m.ending = passes;
            }
            if (kid(c, "segno")) m.segno = true;
            if (kid(c, "coda")) m.coda = m.coda ?? ticks(cursor);
            break;
          }
        }
      }
      Object.assign(m, { beats, beatType, fifths, nominal: (beats * 4 * TPQ) / beatType, length: Math.max(m.length, end) });
    });
    // Klammern reichen bis zu ihrem Ende
    let open: number[] | null = null;
    measuresOf(part).forEach((el, i) => {
      const m = measures[i];
      if (m.ending) open = m.ending;
      else if (open) m.ending = open;
      const stops = kids(el, "barline").some((b) => ["stop", "discontinue"].includes(kid(b, "ending")?.getAttribute("type") ?? ""));
      if (stops) open = null;
    });
  });
  if (!notes.some((n) => n.midi !== null)) throw new ScoreError("In der Datei stecken keine Noten.");
  for (const m of measures) if (!m.length) m.length = m.nominal;

  if (!tempos.length) tempos.push({ measure: 0, onset: 0, bpm: DEFAULT_BPM });
  tempos.sort((a, b) => a.measure - b.measure || a.onset - b.onset);
  if (tempos[0].measure || tempos[0].onset) tempos.unshift({ measure: 0, onset: 0, bpm: tempos[0].bpm });
  return { notes, measures, tempos: tempos.filter((t, i) => !i || t.bpm !== tempos[i - 1].bpm) };
}

/** Takte, in denen die Notenwerte nicht zur Taktart passen (und die noch niemand bestätigt hat). */
export function suspiciousMeasures(score: Score): number[] {
  const { measures: ms } = score;
  const out: number[] = [];
  ms.forEach((m, i) => {
    if (m.checked) return;
    const { rh, lh } = m.extent;
    if (rh > m.nominal || lh > m.nominal) return void out.push(i);
    if (rh && lh && rh !== lh) return void out.push(i);
    const len = Math.max(rh, lh);
    // Auftakt, Schlusstakt und an einer Wiederholung geteilte Takte dürfen kürzer sein
    const mayBeShort = m.pickup || i === 0 || i === ms.length - 1 || m.repeatEnd > 0 || m.repeatStart || ms[i - 1].repeatEnd > 0;
    if (len && len < m.nominal && !mayBeShort) out.push(i);
  });
  return out;
}
