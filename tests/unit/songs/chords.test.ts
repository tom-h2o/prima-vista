// @vitest-environment jsdom
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { displayXml, harmonyText, parseChord } from "@/lib/songs/chords";
import { readMusicXml } from "@/lib/songs/xml";
import { attrs, bar, doc } from "./fixture";

const el = (xml: string) => new DOMParser().parseFromString(xml, "application/xml").documentElement;

describe("Akkordnamen", () => {
  it("liest deutsche und englische Schreibweise", () => {
    expect(parseChord("Hm7", "deutsch")).toEqual({ step: "B", alter: 0, suffix: "m7", bass: null });
    expect(parseChord("Bm7", "englisch")).toEqual({ step: "B", alter: 0, suffix: "m7", bass: null });
    expect(parseChord("B7", "deutsch")).toEqual({ step: "B", alter: -1, suffix: "7", bass: null });
    expect(parseChord("A/Gis", "deutsch")).toEqual({ step: "A", alter: 0, suffix: "", bass: { step: "G", alter: 1 } });
    expect(parseChord("Cism7", "deutsch")).toEqual({ step: "C", alter: 1, suffix: "m7", bass: null });
    expect(parseChord("Es", "deutsch")).toEqual({ step: "E", alter: -1, suffix: "", bass: null });
    expect(parseChord("Asus4", "deutsch")).toEqual({ step: "A", alter: 0, suffix: "sus4", bass: null });
    expect(parseChord("Esus4", "deutsch")).toEqual({ step: "E", alter: 0, suffix: "sus4", bass: null });
    expect(parseChord("F#m/C#", "englisch")).toEqual({ step: "F", alter: 1, suffix: "m", bass: { step: "C", alter: 1 } });
    expect(parseChord("N.C.", "deutsch")).toBeNull();
  });
  it("zeigt importierte Akkorde deutsch", () => {
    expect(harmonyText(el('<harmony><root><root-step>B</root-step></root><kind text="m7">minor-seventh</kind></harmony>'))).toBe("Hm7");
    expect(harmonyText(el("<harmony><root><root-step>B</root-step><root-alter>-1</root-alter></root><kind>major</kind></harmony>"))).toBe("B");
    expect(harmonyText(el("<harmony><root><root-step>F</root-step><root-alter>1</root-alter></root><kind>minor</kind></harmony>"))).toBe("Fism");
    expect(harmonyText(el("<harmony><root><root-step>A</root-step></root><kind>major</kind><bass><bass-step>G</bass-step><bass-alter>1</bass-alter></bass></harmony>"))).toBe("A/Gis");
    expect(harmonyText(el("<harmony><root><root-step>E</root-step></root><kind>suspended-fourth</kind><degree><degree-value>7</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree></harmony>"))).toBe("Esus4(7)");
  });
  it("schreibt den Text für die Anzeige um, ohne das Original zu ändern", () => {
    const d = readMusicXml(strToU8(doc([attrs() + bar("C", '<harmony><root><root-step>B</root-step></root><kind text="m7">minor-seventh</kind></harmony>')])));
    expect(displayXml(d)).toContain('<numeral-root text="Hm7">');
    expect(d.getElementsByTagName("root-step")).toHaveLength(1);
  });
});
