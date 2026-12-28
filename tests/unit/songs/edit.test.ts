// @vitest-environment jsdom
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { readMusicXml, serialize } from "@/lib/songs/xml";
import { parseScore, suspiciousMeasures, TPQ } from "@/lib/songs/score";
import { deleteNote, markChecked, setDuration, transposeNote } from "@/lib/songs/edit";
import { attrs, backup, bar, doc, note } from "./fixture";

const open = (ms: string[]) => readMusicXml(strToU8(doc(ms.map((m, i) => (i ? m : attrs() + m)))));
const rh = (d: Document) => parseScore(d).notes.filter((n) => n.hand === "rh").map((n) => [n.midi, n.duration / TPQ]);

describe("Noten korrigieren", () => {
  it("verschiebt einen Ton um einen Halbton, passend zur Tonart geschrieben", () => {
    const d = open([bar("F")]);
    transposeNote(d, 0, 1);
    expect(rh(d)[0]).toEqual([78, 1]);
    expect(serialize(d)).toContain("<step>F</step><alter>1</alter>");
    transposeNote(d, 0, -2);
    expect(rh(d)[0]).toEqual([76, 1]);
  });
  it("verschiebt gebundene Töne gemeinsam", () => {
    const d = open([note("D", 5, 4, { tie: "start" }), note("D", 5, 4, { tie: "stop" })]);
    transposeNote(d, 1, 1);
    expect(rh(d)).toEqual([[75, 4], [75, 4]]);
  });
  it("ändert die Länge des ganzen Akkords und verschiebt die folgenden Noten", () => {
    const d = open([note("C", 5, 2) + note("E", 5, 2, { chord: true }) + note("G", 5, 1) + backup(3) + note("C", 3, 4, { staff: 2, voice: 5 }), bar()]);
    setDuration(d, 1, 3 * TPQ);
    expect(rh(d).slice(0, 3)).toEqual([[72, 3], [76, 3], [79, 1]]);
    expect(parseScore(d).notes[2].onset).toBe(3 * TPQ);
    // die linke Hand bleibt am Taktanfang
    expect(parseScore(d).notes[3].onset).toBe(0);
    expect(serialize(d)).toContain("<dot/>");
  });
  it("löscht einen Akkordton, eine einzelne Note wird zur Pause, eine Pause verschwindet", () => {
    const d = open([note("C", 5, 4) + note("E", 5, 4, { chord: true }) + backup(4) + note("C", 3, 4, { staff: 2, voice: 5 })]);
    deleteNote(d, 0);
    expect(rh(d)).toEqual([[76, 4]]);
    deleteNote(d, 0);
    expect(rh(d)).toEqual([[null, 4]]);
    deleteNote(d, 0);
    expect(rh(d)).toEqual([]);
    expect(parseScore(d).notes[0]).toMatchObject({ hand: "lh", onset: 0 });
  });
  it("merkt sich, dass ein markierter Takt geprüft ist", () => {
    const d = open([bar(), note("C", 5, 3), bar()]);
    expect(suspiciousMeasures(parseScore(d))).toEqual([1]);
    markChecked(d, 1);
    const again = readMusicXml(strToU8(serialize(d)));
    expect(suspiciousMeasures(parseScore(again))).toEqual([]);
  });
});
