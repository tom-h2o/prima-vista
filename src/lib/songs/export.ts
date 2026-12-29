// Noten als Datei herausgeben: MusicXML mit den Namen aus der App.
import { kid, kids, serialize, text } from "./xml";

export interface Names {
  title: string;
  composer: string;
}

/** Dateiname ohne Zeichen, die Windows, Android oder iOS ablehnen */
export function fileName(title: string, extension: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .slice(0, 90)
    .replace(/^[. ]+|[. ]+$/g, "");
  return `${base || "Noten"}.${extension}`;
}

/** MusicXML verlangt diese Reihenfolge am Anfang der Datei */
const HEAD = ["work", "movement-number", "movement-title", "identification", "defaults", "credit", "part-list"];

export function exportXml(source: Document, { title, composer }: Names): string {
  const doc = source.cloneNode(true) as Document;
  const root = doc.documentElement;
  const make = (name: string, content = "") => {
    const el = doc.createElementNS(root.namespaceURI, name);
    el.textContent = content;
    return el;
  };
  /** Vorhandenes Element am Dateianfang oder ein neues an der richtigen Stelle */
  const head = (name: string) => {
    const found = kid(root, name);
    if (found) return found;
    const later = HEAD.slice(HEAD.indexOf(name) + 1);
    return root.insertBefore(make(name), kids(root).find((e) => later.includes(e.tagName)) ?? null);
  };

  const composers = kids(root, "identification").flatMap((i) => kids(i, "creator")).filter((c) => c.getAttribute("type") === "composer");
  const old = [text(root, "work", "work-title"), text(root, "movement-title"), ...composers.map((c) => c.textContent?.trim())];
  // Gedruckte Überschriften würden sonst weiter die alten Namen zeigen
  for (const c of kids(root, "credit")) {
    const words = kids(c, "credit-words").map((w) => w.textContent?.trim()).join(" ");
    if (["title", "composer"].includes(text(c, "credit-type")) || (words && old.includes(words))) c.remove();
  }
  kid(root, "movement-title")?.remove();
  composers.forEach((c) => c.remove());

  const work = head("work");
  kid(work, "work-title")?.remove();
  work.insertBefore(make("work-title", title), kid(work, "opus"));
  if (composer) {
    const creator = make("creator", composer);
    creator.setAttribute("type", "composer");
    head("identification").prepend(creator);
  }
  // Die Datei wird immer als UTF-8 geschrieben, egal wie das Original gespeichert war
  return `<?xml version="1.0" encoding="UTF-8"?>${serialize(doc).replace(/^<\?xml[^>]*\?>\s*/, "")}`;
}
