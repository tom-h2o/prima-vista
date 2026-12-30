// @vitest-environment jsdom
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { harmonyText } from "@/lib/songs/chords";
import { playOrder } from "@/lib/songs/playback";
import { parseScore, suspiciousMeasures, TPQ } from "@/lib/songs/score";
import { buildFromPages, readPageResult, type PageResult, type SystemResult, type TranscriptMeasure } from "@/lib/songs/transcript";
import { readMusicXml } from "@/lib/songs/xml";

const n = (p: string[], d: number, gebunden: string[] = []) => ({ p, d, gebunden });
const m = (o: Partial<TranscriptMeasure> = {}): TranscriptMeasure => ({
  taktart: null, rechts: [[n(["C5"], 4)]], links: [[n(["C3"], 4)]], schluesselRechts: null, schluesselLinks: null, klammer: null, zeichen: [], akkorde: [], ...o,
});
const sys = (takte: TranscriptMeasure[], o: Partial<SystemResult> = {}): SystemResult => ({ lesbar: true, vorzeichen: 0, takte, ...o });
const page = (systeme: SystemResult[], o: Partial<PageResult> = {}): PageResult => ({ akkordschreibweise: "deutsch", tempo: null, systeme, ...o });
const build = (...pages: PageResult[]) => {
  const r = buildFromPages(pages);
  const doc = readMusicXml(strToU8(r.xml));
  return { ...r, doc, score: parseScore(doc) };
};

describe("Erkannte Seiten zu MusicXML", () => {
  it("übernimmt Töne, Längen, Tempo und Taktart", () => {
    const { score } = build(
      page([sys([m({ taktart: "3/4", rechts: [[n(["C#5", "A4"], 1.5), n([], 0.5), n(["Bb4"], 1)]], links: [[n(["A2"], 3)]] })], { vorzeichen: 2 })], { tempo: 90 }),
    );
    expect(score.tempos[0].bpm).toBe(90);
    expect(score.measures[0]).toMatchObject({ beats: 3, beatType: 4, fifths: 2, length: 3 * TPQ });
    expect(score.notes.map((x) => [x.hand, x.onset / TPQ, x.duration / TPQ, x.midi])).toEqual([
      ["rh", 0, 1.5, 73], ["rh", 0, 1.5, 69], ["rh", 1.5, 0.5, null], ["rh", 2, 1, 70], ["lh", 0, 3, 45],
    ]);
  });

  it("merkt sich Seiten, auf denen Zeilen fehlen können", () => {
    const { systems } = build(page([sys([m()]), sys([m()])], { unvollstaendig: true }), page([sys([m()])]));
    expect(systems.map((s) => s.incomplete)).toEqual([true, true, undefined]);
  });

  it("rundet Triolen genau und fasst sie zusammen", () => {
    const { score, xml } = build(page([sys([m({ rechts: [[n(["C5"], 0.333), n(["D5"], 0.333), n(["E5"], 0.333), n(["F5"], 3)]] })])]));
    expect(score.notes.slice(0, 4).map((x) => x.duration)).toEqual([320, 320, 320, 3 * TPQ]);
    expect(xml.match(/<tuplet type="start"/g)).toHaveLength(1);
    expect(xml.match(/<tuplet type="stop"/g)).toHaveLength(1);
    expect(suspiciousMeasures(score)).toEqual([]);
  });

  it("bindet nur die genannten Töne, auch über das Seitenende", () => {
    const { score } = build(
      page([sys([m({ rechts: [[n(["D5", "B4"], 4, ["D5"])]] })])]),
      page([sys([m({ rechts: [[n(["D5", "B4"], 4)]] })])]),
    );
    expect(score.notes.filter((x) => x.hand === "rh").map((x) => [x.midi, x.tieStart, x.tieStop])).toEqual([
      [74, true, false], [71, false, false], [74, false, true], [71, false, false],
    ]);
  });

  it("lässt einen Haltebogen ohne passenden Zielton weg", () => {
    const { score } = build(page([sys([m({ rechts: [[n(["D5"], 4, ["D5"])]] }), m()])]));
    expect(score.notes.some((x) => x.tieStart)).toBe(false);
  });

  it("kennt zwei Stimmen in einer Hand", () => {
    const { score } = build(page([sys([m({ rechts: [[n(["G5"], 4)], [n(["C5"], 2), n(["D5"], 2)]] })])]));
    expect(score.notes.filter((x) => x.hand === "rh").map((x) => [x.onset / TPQ, x.midi])).toEqual([[0, 79], [0, 72], [2, 74]]);
    expect(score.notes.find((x) => x.hand === "lh")!.onset).toBe(0);
  });

  it("setzt Wiederholungen, Klammern und D.S. al Coda", () => {
    const z = (art: string, ort = "ende") => ({ art, ort }) as TranscriptMeasure["zeichen"][number];
    const { score } = build(
      page([
        sys([m({ zeichen: [z("segno", "anfang")] }), m({ klammer: 1, zeichen: [z("wiederholung-ende")] }), m({ klammer: 2, zeichen: [z("coda")] }), m({ zeichen: [z("ds-al-coda")] }), m({ zeichen: [z("coda", "anfang")] })]),
      ]),
    );
    expect(playOrder(score).map((i) => i + 1)).toEqual([1, 2, 1, 3, 4, 1, 3, 5]);
  });

  it("deutet B je nach Schreibweise", () => {
    const names = (r: ReturnType<typeof build>) => Array.from(r.doc.getElementsByTagName("harmony")).map(harmonyText);
    const a = (t: string) => m({ akkorde: [{ t, beat: 0 }] });
    expect(names(build(page([sys([a("B7"), a("Hm7")])], { akkordschreibweise: "englisch" })))).toEqual(["B7", "Hm7"]);
    expect(names(build(page([sys([a("Bm7"), a("F#m/A")])], { akkordschreibweise: "englisch" })))).toEqual(["Hm7", "Fism/A"]);
  });

  it("merkt sich, welche Takte zu welchem System gehören", () => {
    const r = build(page([sys([m(), m()]), sys([m()], { lesbar: false })]), page([sys([m()])]));
    expect(r.systems).toEqual([
      { page: 0, system: 0, from: 0, to: 1, legible: true },
      { page: 0, system: 1, from: 2, to: 2, legible: false },
      { page: 1, system: 0, from: 3, to: 3, legible: true },
    ]);
  });

  it("weist unbrauchbare Antworten zurück und verwirft unlesbare Töne", () => {
    expect(() => readPageResult({ systeme: "x" })).toThrow();
    const ok = readPageResult(page([sys([m({ rechts: [[n(["C5", "??"], 4)]] })])]));
    expect(ok.systeme[0].takte[0].rechts[0][0].p).toEqual(["C5"]);
  });
});
