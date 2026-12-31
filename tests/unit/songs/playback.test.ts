// @vitest-environment jsdom
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { readMusicXml } from "@/lib/songs/xml";
import { parseScore } from "@/lib/songs/score";
import { buildTimeline, playOrder } from "@/lib/songs/playback";
import { attrs, backup, bar, doc, note } from "./fixture";

const parse = (ms: string[]) => parseScore(readMusicXml(strToU8(doc(ms.map((m, i) => (i ? m : attrs() + m))))));
const order = (ms: string[]) => playOrder(parse(ms)).map((i) => i + 1);
const left = (x: string) => `<barline location="left">${x}</barline>`;
const right = (x: string) => `<barline location="right">${x}</barline>`;
const fwd = left('<repeat direction="forward"/>');
const back = right('<repeat direction="backward"/>');
const words = (w: string) => `<direction><direction-type><words>${w}</words></direction-type></direction>`;
const sign = (s: string) => `<direction><direction-type><${s}/></direction-type></direction>`;

describe("Ablauf", () => {
  it("spielt Wiederholungen", () => {
    expect(order([bar(), bar() + back, bar()])).toEqual([1, 2, 1, 2, 3]);
    expect(order([bar(), fwd + bar(), bar() + back, bar()])).toEqual([1, 2, 3, 2, 3, 4]);
  });
  it("spielt Klammern 1 und 2", () => {
    const e1 = left('<ending number="1" type="start"/>') + bar() + right('<ending number="1" type="stop"/><repeat direction="backward"/>');
    const e2 = left('<ending number="2" type="start"/>') + bar() + right('<ending number="2" type="stop"/>');
    expect(order([bar(), e1, e2, bar()])).toEqual([1, 2, 1, 3, 4]);
    expect(order([bar(), e1, e2, bar() + back, bar()])).toEqual([1, 2, 1, 3, 4, 4, 5]);
  });
  it("behandelt eine Klammer ohne Nummer wie keine", () => {
    for (const number of ["", " "]) {
      const e = left(`<ending number="${number}" type="start"/>`) + bar() + right(`<ending number="${number}" type="stop"/><repeat direction="backward"/>`);
      expect(order([bar(), e, bar()])).toEqual([1, 2, 1, 2, 3]);
    }
  });
  it("spielt D.C. al Fine ohne die Wiederholung noch einmal", () => {
    expect(order([bar(), bar() + words("Fine") + back, bar() + words("D.C. al Fine")])).toEqual([1, 2, 1, 2, 3, 1, 2]);
  });
  it("spielt D.S. al Coda: Coda-Zeichen am Taktanfang springt vor diesem Takt", () => {
    // 1 | 2 Segno | 3 | 4 (Coda-Zeichen am Anfang) | 5 D.S. al Coda | 6 Coda | 7
    expect(order([bar(), sign("segno") + bar(), bar(), sign("coda") + bar(), bar() + words("D.S. al Coda"), sign("coda") + bar(), bar()])).toEqual([
      1, 2, 3, 4, 5, 2, 3, 6, 7,
    ]);
  });
  it("versteht die Angaben aus <sound>", () => {
    const s = (a: string) => `<direction><direction-type><words> </words></direction-type><sound ${a}/></direction>`;
    expect(order([s('segno="a"') + bar(), bar() + s('tocoda="b"'), bar() + s('dalsegno="a"'), s('coda="b"') + bar()])).toEqual([1, 2, 3, 1, 2, 4]);
  });
  it("hängt bei widersprüchlichen Zeichen nicht fest", () => {
    expect(order([bar() + words("D.S. al Coda"), bar()])).toEqual([1, 2]);
  });
});

describe("Zeitachse", () => {
  it("rechnet Einsätze in Sekunden und verbindet Haltebögen über den Takt", () => {
    const t = buildTimeline(
      parse([
        '<direction><sound tempo="60"/></direction>' + note("C", 5, 3) + note("D", 5, 1, { tie: "start" }) + backup(4) + note("C", 3, 4, { staff: 2, voice: 5 }),
        note("D", 5, 1, { tie: "stop" }) + note("E", 5, 3) + backup(4) + note("C", 3, 4, { staff: 2, voice: 5 }),
      ]),
    );
    expect(t.events.filter((e) => e.hand === "rh").map((e) => [e.t, e.dur, e.midi])).toEqual([[0, 3, 72], [3, 2, 74], [5, 3, 76]]);
    expect(t.length).toBe(8);
    expect(t.bars.map((b) => [b.measure, b.t, b.length])).toEqual([[0, 0, 4], [1, 4, 4]]);
  });
  it("beachtet Tempowechsel mitten im Stück, auch nach einem Sprung", () => {
    const fast = '<direction><sound tempo="120"/></direction>';
    const slow = '<direction><sound tempo="60"/></direction>';
    const t = buildTimeline(parse([slow + bar(), fast + bar() + back]));
    expect(t.bars.map((b) => b.t)).toEqual([0, 4, 6, 10]);
  });
  it("spielt einen Abschnitt in Schleife ohne Sprünge", () => {
    const t = buildTimeline(parse([bar(), bar() + back, bar()]), { from: 1, to: 2 });
    expect(t.bars.map((b) => b.measure)).toEqual([1, 2]);
    expect(t.bars[0].t).toBe(0);
  });
  it("schlägt einen gebundenen Ton neu an, wenn der Anfang wegen eines Sprungs fehlt", () => {
    const t = buildTimeline(parse([note("D", 5, 4, { tie: "start" }), note("D", 5, 4, { tie: "stop" })]), { from: 1, to: 1 });
    expect(t.events).toHaveLength(1);
  });
});
