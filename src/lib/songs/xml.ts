// MusicXML lesen und auf die Klavierstimme zuschneiden. Läuft im Browser (DOMParser).
import { strFromU8, unzipSync } from "fflate";

/** Fehler mit einer Meldung, die so angezeigt werden kann. */
export class ScoreError extends Error {}

export const kids = (el: Element, name?: string): Element[] =>
  Array.from(el.children).filter((c) => !name || c.tagName === name);
export const kid = (el: Element, ...path: string[]): Element | null => {
  let cur: Element | null = el;
  for (const p of path) cur = cur ? (kids(cur, p)[0] ?? null) : null;
  return cur;
};
export const text = (el: Element, ...path: string[]): string => kid(el, ...path)?.textContent?.trim() ?? "";
export const num = (el: Element, ...path: string[]): number => Number(text(el, ...path)) || 0;
export const parts = (doc: Document): Element[] => kids(doc.documentElement, "part");
export const measuresOf = (part: Element): Element[] => kids(part, "measure");

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes);
}

function unzip(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.(xml|musicxml)$/i.test(f.name) });
  } catch {
    throw new ScoreError("Die Datei lässt sich nicht öffnen.");
  }
  const container = files["META-INF/container.xml"];
  const path = container && /full-path="([^"]+)"/.exec(strFromU8(container))?.[1];
  const main = (path && files[path]) || Object.entries(files).find(([n]) => !n.startsWith("META-INF"))?.[1];
  if (!main) throw new ScoreError("In der Datei stecken keine Noten.");
  return decode(main);
}

const staveCount = (part: Element) =>
  Math.max(1, ...measuresOf(part).flatMap((m) => kids(m, "attributes").map((a) => num(a, "staves"))));

/** Übernimmt Akkorde, Tempo und Sprungzeichen aus einer Stimme, die wegfällt (z. B. Gesang). */
function moveMarks(from: Element, to: Element) {
  const target = measuresOf(to);
  const hasChords = target.some((m) => kid(m, "harmony"));
  let fromDiv = 1;
  let toDiv = 1;
  measuresOf(from).forEach((m, i) => {
    const goal = target[i];
    if (!goal) return;
    for (const a of kids(goal, "attributes")) toDiv = num(a, "divisions") || toDiv;
    const found: { at: number; el: Element }[] = [];
    let cursor = 0;
    for (const el of kids(m)) {
      if (el.tagName === "attributes") fromDiv = num(el, "divisions") || fromDiv;
      else if (el.tagName === "backup") cursor -= num(el, "duration");
      else if (el.tagName === "forward") cursor += num(el, "duration");
      else if (el.tagName === "note") {
        if (kid(el, "chord")) continue;
        cursor += num(el, "duration");
      } else if ((el.tagName === "harmony" && !hasChords) || (el.tagName === "direction" && isStructural(el) && !hasSameMark(goal, el))) {
        found.push({ at: Math.round((cursor * toDiv) / fromDiv), el });
      }
    }
    if (!found.length) return;
    const doc = to.ownerDocument;
    const step = (name: string, d: number) => {
      const e = doc.createElement(name);
      e.appendChild(doc.createElement("duration")).textContent = String(d);
      return e;
    };
    const anchor = kids(goal).find((e) => !["attributes", "print", "barline"].includes(e.tagName)) ?? null;
    let at = 0;
    for (const f of found) {
      if (f.at !== at) goal.insertBefore(step(f.at > at ? "forward" : "backup", Math.abs(f.at - at)), anchor);
      at = f.at;
      kids(f.el, "staff").forEach((s) => s.remove());
      goal.insertBefore(f.el, anchor);
    }
    if (at) goal.insertBefore(step("backup", at), anchor);
  });
}

const isStructural = (d: Element) =>
  !!d.querySelector("sound, segno, coda, metronome") || /d\.?\s?[cs]\.|da capo|dal segno|coda|fine/i.test(d.querySelector("words")?.textContent ?? "");
const hasSameMark = (m: Element, d: Element) => kids(m, "direction").some((x) => isStructural(x) && x.textContent?.trim() === d.textContent?.trim());

/** Liest .musicxml/.xml/.mxl und behält nur das Klavier. */
export function readMusicXml(bytes: Uint8Array): Document {
  const xml = bytes[0] === 0x50 && bytes[1] === 0x4b ? unzip(bytes) : decode(bytes);
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ""), "application/xml");
  const root = doc.documentElement;
  if (root?.tagName === "score-timewise") throw new ScoreError("Diese Art von MusicXML (score-timewise) kann die App nicht lesen.");
  if (root?.tagName !== "score-partwise" || doc.getElementsByTagName("parsererror").length)
    throw new ScoreError("Das ist keine lesbare MusicXML-Datei.");

  const all = parts(doc);
  if (!all.some((p) => p.querySelector("note"))) throw new ScoreError("In der Datei stecken keine Noten.");
  const piano = all.find((p) => staveCount(p) >= 2);
  let keep = all;
  if (piano) keep = [piano];
  else if (all.length > 2) throw new ScoreError("Die Datei enthält mehrere Instrumente, aber keine Klavierstimme mit zwei Notenzeilen.");
  if (piano) for (const p of all) if (p !== piano) moveMarks(p, piano);
  for (const p of all) {
    if (keep.includes(p)) continue;
    const id = p.getAttribute("id");
    p.remove();
    const list = kid(root, "part-list");
    if (list) for (const sp of kids(list, "score-part")) if (sp.getAttribute("id") === id) sp.remove();
  }
  if (piano) {
    const list = kid(root, "part-list");
    if (list) for (const g of kids(list, "part-group")) g.remove();
  }
  return doc;
}

export const serialize = (doc: Document): string => {
  const s = new XMLSerializer().serializeToString(doc);
  return s.startsWith("<?xml") ? s : `<?xml version="1.0" encoding="UTF-8"?>${s}`;
};
export const parseXml = (xml: string): Document => new DOMParser().parseFromString(xml, "application/xml");
