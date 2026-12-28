// Akkordnamen: gedruckten Text lesen und in deutscher Schreibweise anzeigen (H statt B, B statt Bb).
import { kid, kids, num, serialize, text } from "./xml";

export type Spelling = "deutsch" | "englisch";
interface Root {
  step: string;
  alter: number;
}
export interface Chord extends Root {
  suffix: string;
  bass: Root | null;
}

function readRoot(s: string, spelling: Spelling): { root: Root; rest: string } | null {
  const m = (spelling === "deutsch" ? /^([A-H])(is|es|(?<=[AE])s(?!us)|[#♯b♭])?/ : /^([A-G])([#♯b♭])?/).exec(s);
  if (!m) return null;
  const sign = m[2] ?? "";
  let alter = /^(is|#|♯)$/.test(sign) ? 1 : sign ? -1 : 0;
  let step = m[1];
  if (step === "H") step = "B";
  else if (step === "B" && spelling === "deutsch") alter = -1;
  return { root: { step, alter }, rest: s.slice(m[0].length) };
}

/** null = kein Akkord (z. B. „N.C.“) */
export function parseChord(raw: string, spelling: Spelling): Chord | null {
  const [main, ...rest] = raw.trim().split("/");
  const root = readRoot(main, spelling);
  if (!root) return null;
  const bass = rest.length ? readRoot(rest.at(-1)!, spelling) : null;
  // "C6/9" hat keinen Basston, der Zusatz bleibt stehen
  const suffix = root.rest + (rest.length && !bass ? `/${rest.join("/")}` : "");
  return { ...root.root, suffix, bass: bass?.root ?? null };
}

export function german({ step, alter }: Root): string {
  if (step === "B") return alter < 0 ? "B" : alter > 0 ? "His" : "H";
  if (alter > 0) return `${step}is`;
  if (alter < 0) return step === "A" || step === "E" ? `${step}s` : `${step}es`;
  return step;
}

const KIND: Record<string, string> = {
  major: "", minor: "m", augmented: "+", diminished: "dim", dominant: "7", "major-seventh": "maj7", "minor-seventh": "m7",
  "diminished-seventh": "dim7", "augmented-seventh": "+7", "half-diminished": "m7b5", "major-minor": "m(maj7)", "major-sixth": "6",
  "minor-sixth": "m6", "dominant-ninth": "9", "major-ninth": "maj9", "minor-ninth": "m9", "dominant-11th": "11", "major-11th": "maj11",
  "minor-11th": "m11", "dominant-13th": "13", "major-13th": "maj13", "minor-13th": "m13", "suspended-second": "sus2",
  "suspended-fourth": "sus4", power: "5",
};

export function harmonyText(h: Element): string {
  const root = kid(h, "root");
  const kind = kid(h, "kind");
  if (!root || kind?.textContent?.trim() === "none") return "N.C.";
  let out = german({ step: text(root, "root-step"), alter: num(root, "root-alter") });
  const printed = kind?.getAttribute("text");
  if (printed !== null && printed !== undefined) out += printed;
  else {
    out += KIND[kind?.textContent?.trim() ?? ""] ?? "";
    const extra = kids(h, "degree").map((d) => {
      const a = num(d, "degree-alter");
      return (text(d, "degree-type") === "subtract" ? "ohne " : "") + (a > 0 ? "#" : a < 0 ? "b" : "") + text(d, "degree-value");
    });
    if (extra.length) out += `(${extra.join(",")})`;
  }
  const bass = kid(h, "bass");
  if (bass) out += `/${german({ step: text(bass, "bass-step"), alter: num(bass, "bass-alter") })}`;
  return out;
}

/** Fassung für die Notenanzeige: Akkorde als fertiger deutscher Text. */
export function displayXml(doc: Document): string {
  const copy = doc.cloneNode(true) as Document;
  for (const h of Array.from(copy.getElementsByTagName("harmony"))) {
    const label = harmonyText(h);
    const numeral = copy.createElement("numeral");
    const root = copy.createElement("numeral-root");
    root.setAttribute("text", label);
    root.textContent = "1";
    numeral.appendChild(root);
    const kind = copy.createElement("kind");
    kind.textContent = "major";
    for (const c of kids(h)) if (["root", "numeral", "function", "kind", "bass", "degree", "inversion", "frame"].includes(c.tagName)) c.remove();
    h.prepend(numeral, kind);
  }
  return serialize(copy);
}
