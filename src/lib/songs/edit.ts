// Einzelne Noten im MusicXML-Dokument korrigieren.
import { CHECKED, midiOf, noteElements, parseScore, type ScoreNote } from "./score";
import { noteType, TPQ } from "./values";
import { german } from "./chords";
import { kid, kids, measuresOf, num, parts, text } from "./xml";

const SHARP: [string, number][] = [["C", 0], ["C", 1], ["D", 0], ["D", 1], ["E", 0], ["F", 0], ["F", 1], ["G", 0], ["G", 1], ["A", 0], ["A", 1], ["B", 0]];
const FLAT: [string, number][] = [["C", 0], ["D", -1], ["D", 0], ["E", -1], ["E", 0], ["F", 0], ["G", -1], ["G", 0], ["A", -1], ["A", 0], ["B", -1], ["B", 0]];
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];

/** Schreibweise eines Tons, die zur Tonart passt. */
export function spell(midi: number, fifths: number): { step: string; alter: number; octave: number } {
  const pc = ((midi % 12) + 12) % 12;
  const altered = fifths >= 0 ? SHARP_ORDER.slice(0, fifths) : SHARP_ORDER.slice(fifths);
  let hit = Object.keys(PC)
    .map((s) => [s, altered.includes(s) ? Math.sign(fifths) : 0] as [string, number])
    .find(([s, a]) => (PC[s] + a + 12) % 12 === pc);
  hit ??= (fifths >= 0 ? SHARP : FLAT)[pc];
  const [step, alter] = hit;
  return { step, alter, octave: Math.round((midi - PC[step] - alter) / 12) - 1 };
}

const make = (doc: Document, name: string, value?: string) => {
  const e = doc.createElement(name);
  if (value !== undefined) e.textContent = value;
  return e;
};
const drop = (el: Element, ...names: string[]) => names.forEach((n) => kids(el, n).forEach((x) => x.remove()));

function uncheck(measure: Element) {
  for (const n of Array.from(measure.childNodes)) if (n.nodeType === 7 && n.nodeName === CHECKED) n.remove();
}

/** Alle Noten, die mit dieser durch Haltebögen verbunden sind. */
function tieChain(notes: ScoreNote[], index: number, start: (n: ScoreNote) => number): ScoreNote[] {
  const me = notes.find((n) => n.index === index);
  if (!me) return [];
  const chain = [me];
  for (let cur: ScoreNote | undefined = me; cur?.tieStart; ) {
    const c: ScoreNote = cur;
    cur = notes.find((n) => n.tieStop && n.hand === c.hand && n.midi === c.midi && start(n) === start(c) + c.duration);
    if (cur) chain.push(cur);
  }
  for (let cur: ScoreNote | undefined = me; cur?.tieStop; ) {
    const c: ScoreNote = cur;
    cur = notes.find((n) => n.tieStart && n.hand === c.hand && n.midi === c.midi && start(n) + n.duration === start(c));
    if (cur) chain.push(cur);
  }
  return chain;
}

function load(doc: Document) {
  const score = parseScore(doc);
  const starts: number[] = [];
  score.measures.reduce((t, m, i) => ((starts[i] = t), t + m.length), 0);
  return { score, els: noteElements(doc), start: (n: ScoreNote) => starts[n.measure] + n.onset };
}

export function transposeNote(doc: Document, index: number, semitones: number): void {
  const { score, els, start } = load(doc);
  for (const n of tieChain(score.notes, index, start)) {
    if (n.midi === null) continue;
    const el = els[n.index];
    const p = spell(Math.min(108, Math.max(21, n.midi + semitones)), score.measures[n.measure].fifths);
    const pitch = kid(el, "pitch")!;
    pitch.replaceChildren(make(doc, "step", p.step), ...(p.alter ? [make(doc, "alter", String(p.alter))] : []), make(doc, "octave", String(p.octave)));
    drop(el, "accidental");
    uncheck(el.parentElement!);
  }
}

/** Note samt den übrigen Tönen ihres Akkords, erster zuerst. */
function chordOf(el: Element): Element[] {
  let first = el;
  while (kid(first, "chord") && first.previousElementSibling) first = first.previousElementSibling;
  const out = [first];
  for (let n = first.nextElementSibling; n && n.tagName === "note" && kid(n, "chord"); n = n.nextElementSibling) out.push(n);
  return out;
}

/** Gleicht das nächste <backup> aus, damit die folgenden Stimmen an ihrem Platz bleiben. */
function shiftBackup(el: Element, delta: number) {
  for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.tagName !== "backup") continue;
    const d = num(n, "duration") + delta;
    if (d > 0) kid(n, "duration")!.textContent = String(d);
    else n.remove();
    return;
  }
}

function divisionsAt(el: Element): number {
  const measure = el.parentElement!;
  let div = 1;
  for (const m of measuresOf(measure.parentElement!)) {
    for (const c of kids(m)) {
      if (c === el) return div;
      if (c.tagName === "attributes") div = num(c, "divisions") || div;
    }
  }
  return div;
}

function scaleDivisions(doc: Document, factor: number) {
  for (const p of parts(doc))
    for (const m of measuresOf(p))
      for (const c of kids(m)) {
        const el = c.tagName === "attributes" ? kid(c, "divisions") : kid(c, "duration");
        if (el) el.textContent = String(Number(el.textContent) * factor);
      }
}

export function setDuration(doc: Document, index: number, ticks: number): void {
  const el = noteElements(doc)[index];
  if (!el) return;
  let div = divisionsAt(el);
  const wanted = (ticks * div) / TPQ;
  if (!Number.isInteger(wanted)) {
    const factor = [2, 3, 4, 6, 8, 12, 16, 24].find((f) => Number.isInteger(wanted * f)) ?? 960;
    scaleDivisions(doc, factor);
    div *= factor;
  }
  const chord = chordOf(el);
  const next = Math.round((ticks * div) / TPQ);
  const delta = next - num(chord[0], "duration");
  const t = noteType(ticks);
  for (const n of chord) {
    kid(n, "duration")!.textContent = String(next);
    kid(n, "rest")?.removeAttribute("measure");
    drop(n, "type", "dot", "time-modification");
    kids(n, "notations").forEach((x) => drop(x, "tuplet"));
    if (t) {
      // Reihenfolge laut Schema: … voice, type, dot, accidental, …, staff
      const after = kid(n, "voice") ?? kids(n, "tie").at(-1) ?? kid(n, "duration")!;
      after.after(make(doc, "type", t.type), ...Array.from({ length: t.dots }, () => make(doc, "dot")));
    }
  }
  shiftBackup(chord.at(-1)!, delta);
  const measure = el.parentElement!;
  kids(measure, "note").forEach((n) => drop(n, "beam"));
  uncheck(measure);
}

function dropTie(el: Element, type: "start" | "stop") {
  for (const t of kids(el, "tie")) if (t.getAttribute("type") === type) t.remove();
  for (const n of kids(el, "notations")) for (const t of kids(n, "tied")) if (t.getAttribute("type") === type) t.remove();
}

/** Akkordton entfernen; eine einzelne Note wird zur Pause; eine Pause verschwindet ganz. */
export function deleteNote(doc: Document, index: number): void {
  const { score, els, start } = load(doc);
  const el = els[index];
  if (!el) return;
  const me = score.notes.find((n) => n.index === index)!;
  for (const n of tieChain(score.notes, index, start)) {
    if (n.index === index) continue;
    if (start(n) + n.duration === start(me)) dropTie(els[n.index], "start");
    if (start(me) + me.duration === start(n)) dropTie(els[n.index], "stop");
  }
  const measure = el.parentElement!;
  const chord = chordOf(el);
  if (chord.length > 1) {
    if (chord[0] === el) drop(chord[1], "chord");
    el.remove();
  } else if (midiOf(el) !== null) {
    kid(el, "pitch")!.replaceWith(make(doc, "rest"));
    drop(el, "tie", "accidental", "stem", "notehead", "beam", "lyric", "notations");
  } else {
    shiftBackup(el, -num(el, "duration"));
    el.remove();
  }
  uncheck(measure);
}

/** Ein markierter Takt wurde angesehen und ist in Ordnung. */
export function markChecked(doc: Document, measure: number): void {
  const m = measuresOf(parts(doc)[0])[measure];
  if (!m) return;
  uncheck(m);
  m.insertBefore(doc.createProcessingInstruction(CHECKED, "ja"), m.firstChild);
}


/** Deutscher Name eines Tons, z. B. „Cis“ */
export function toneName(doc: Document, index: number): string {
  const p = kid(noteElements(doc)[index], "pitch");
  return p ? german({ step: text(p, "step"), alter: num(p, "alter") }) : "";
}
