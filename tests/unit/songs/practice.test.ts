// @vitest-environment jsdom
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildTimeline } from "@/lib/songs/playback";
import { autosBetween, buildPractice, PracticeRun } from "@/lib/songs/practice";
import { parseScore } from "@/lib/songs/score";
import { readMusicXml } from "@/lib/songs/xml";
import { attrs, backup, bar, doc, note, rest } from "./fixture";

const tempo = '<direction><sound tempo="60"/></direction>';
const line = (ms: string[], loop?: { from: number; to: number }) => buildTimeline(parseScore(readMusicXml(strToU8(doc(ms.map((m, i) => (i ? m : attrs() + tempo + m)))))), loop);
const ALL = { low: 21, high: 108 };
const both = { rh: true, lh: true };
const right = { rh: true, lh: false };
const plan = (ms: string[], hands = both, keys = ALL) => buildPractice(line(ms), hands, keys);
const left = (step: string, o: number, d: number) => note(step, o, d, { staff: 2, voice: 5 });

describe("Was zu spielen ist", () => {
  it("fasst gleichzeitige Töne beider Hände zusammen, jeden Ton nur einmal", () => {
    const p = plan([note("C", 5, 2) + note("E", 5, 2, { chord: true }) + note("G", 5, 2) + backup(4) + left("C", 5, 2) + left("C", 3, 2)]);
    expect(p.steps.map((s) => [s.measure, s.t, s.wanted])).toEqual([[0, 0, [72, 76]], [0, 2, [48, 79]]]);
    expect(p.steps[0].notes).toHaveLength(3); // drei Notenköpfe, zwei Tasten
    expect(p.autos).toEqual([]);
  });
  it("verlangt übergebundene Töne nicht noch einmal", () => {
    const p = plan([note("C", 5, 4, { tie: "start" }), note("C", 5, 2, { tie: "stop" }) + note("D", 5, 2)]);
    expect(p.steps.map((s) => s.wanted)).toEqual([[72], [74]]);
  });
  it("gibt die andere Hand der Begleitung und Töne außerhalb der Tastatur immer der App", () => {
    const p = plan([bar("C"), note("C", 8, 4) + backup(4) + left("C", 3, 4)], right, { low: 36, high: 96 });
    expect(p.steps.map((s) => s.measure)).toEqual([0, 0, 0, 0]);
    expect(p.autos.map((a) => [a.t, a.midi, a.always])).toEqual([[0, 48, false], [4, 48, false], [4, 108, true]]);
    expect(autosBetween(p, 4, 8, false).map((a) => [a.after, a.midi])).toEqual([[0, 108]]);
    expect(autosBetween(p, 0, 4, true).map((a) => [a.after, a.midi])).toEqual([[0, 48]]);
  });
  it("kennt den Durchlauf bei Wiederholungen", () => {
    const p = plan([bar("C") + '<barline location="right"><repeat direction="backward"/></barline>', bar("D")], right);
    expect(p.steps.map((s) => s.bar)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]);
    expect(p.steps[4]).toMatchObject({ measure: 0, t: 4 });
  });
  it("liefert nichts, wenn die Hand Pause hat", () => {
    expect(plan([rest(4) + backup(4) + left("C", 3, 4)], right).steps).toEqual([]);
  });
});

describe("Mitspielen", () => {
  const four = [note("C", 5, 2) + note("E", 5, 2, { chord: true }) + note("G", 5, 2), note("A", 5, 4), note("B", 5, 4), note("C", 6, 4)];
  it("wartet auf alle Töne eines Akkords in beliebiger Reihenfolge", () => {
    const r = new PracticeRun(plan(four));
    expect(r.press(76)).toBe("hit");
    expect(r.press(76)).toBe("ignored"); // schon richtig, noch einmal gedrückt
    expect([...r.hits]).toEqual([76]);
    expect(r.press(72)).toBe("next");
    expect(r.hits.size).toBe(0);
    expect(r.step.wanted).toEqual([79]);
  });
  it("bleibt bei falschen Tönen stehen, richtige bleiben gültig, falsche Oktave ist falsch", () => {
    const r = new PracticeRun(plan(four));
    r.press(72);
    expect(r.press(64)).toBe("wrong");
    expect([...r.hits]).toEqual([72]);
    expect(r.needsHelp).toBe(false);
    r.press(65);
    expect(r.needsHelp).toBe(true); // nach zwei falschen Tönen
    expect(r.press(76)).toBe("next");
    expect(r.needsHelp).toBe(false);
  });
  it("wertet auf Anhieb richtige Griffe und nennt die Takte, die gehakt haben", () => {
    const r = new PracticeRun(plan(four));
    r.press(72); r.press(76); r.press(79);
    r.press(1); r.press(81); // Takt 2: ein falscher Ton
    r.help(); r.press(83); // Takt 3: Hilfe
    expect(r.press(84)).toBe("end");
    expect(r.summary()).toEqual({ total: 5, clean: 3, percent: 60, errors: 1, spots: [{ from: 1, to: 2 }] });
  });
  it("sagt nur bei fehlerfreiem Spiel 100 %", () => {
    const p = plan(Array.from({ length: 60 }, () => bar("C")), right);
    const r = new PracticeRun(p);
    r.press(1);
    while (r.press(72) !== "end");
    expect(r.summary()).toMatchObject({ total: 240, clean: 239, percent: 99 });
  });
  it("zählt beim Abbrechen den Griff mit, an dem man hängt, sonst nur Gespieltes", () => {
    const r = new PracticeRun(plan(four));
    expect(r.summary().total).toBe(0);
    r.press(72); r.press(76);
    expect(r.summary()).toMatchObject({ total: 1, percent: 100, spots: [] });
    r.press(1);
    expect(r.summary()).toMatchObject({ total: 2, clean: 1, spots: [{ from: 0, to: 0 }] });
  });
  it("nennt höchstens fünf Stellen, die schwierigste zuerst, benachbarte bis vier Takte zusammen", () => {
    const p = plan(Array.from({ length: 20 }, () => note("C", 5, 4)));
    const r = new PracticeRun(p);
    const wrong: Record<number, number> = { 0: 1, 2: 1, 4: 1, 6: 1, 8: 3, 10: 1, 11: 1, 12: 1, 13: 1, 14: 1 };
    for (let i = 0; i < 20; i++) {
      for (let k = 0; k < (wrong[i] ?? 0); k++) r.press(1);
      r.press(72);
    }
    expect(r.summary().spots).toEqual([{ from: 10, to: 13 }, { from: 8, to: 8 }, { from: 0, to: 0 }, { from: 2, to: 2 }, { from: 4, to: 4 }]);
  });
  it("beginnt auch mitten im Stück", () => {
    const r = new PracticeRun(plan(four), 3);
    expect(r.step.wanted).toEqual([83]);
    r.press(83);
    expect(r.press(84)).toBe("end");
    expect(r.summary().total).toBe(2);
  });
});
