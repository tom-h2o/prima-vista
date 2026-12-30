// @vitest-environment jsdom
import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { readMusicXml, ScoreError, serialize } from "@/lib/songs/xml";
import { parseScore, suspiciousMeasures, TPQ } from "@/lib/songs/score";
import { attrs, backup, bar, doc, note, rest } from "./fixture";

const parse = (xml: string) => parseScore(readMusicXml(strToU8(xml)));

describe("MusicXML einlesen", () => {
  it("liest Noten beider Hände mit Einsatz und Länge", () => {
    const s = parse(doc([attrs() + note("C", 5, 1) + note("E", 5, 1, { chord: true }) + note("F", 5, 3, { alter: 1 }) + backup(4) + note("C", 3, 4, { staff: 2, voice: 5 })]));
    expect(s.notes.map((n) => [n.hand, n.onset / TPQ, n.duration / TPQ, n.midi])).toEqual([
      ["rh", 0, 1, 72],
      ["rh", 0, 1, 76],
      ["rh", 1, 3, 78],
      ["lh", 0, 4, 48],
    ]);
  });

  it("rückt bei Stichnoten die Zeit weiter, ohne sie mitzuspielen", () => {
    const cue = (n: string) => n.replace("<note>", "<note><cue/>");
    const lh = backup(4) + note("C", 3, 4, { staff: 2, voice: 5 });
    const chord = cue(note("E", 5, 1)).replace("<cue/>", "<cue/><chord/>");
    const front = parse(doc([attrs() + cue(note("C", 5, 1)) + chord + cue(note("D", 5, 1)) + note("E", 5, 1) + note("F", 5, 1) + lh]));
    expect(front.notes.filter((n) => n.hand === "rh").map((n) => [n.midi, n.onset / TPQ])).toEqual([[76, 2], [77, 3]]);
    // Stichnoten am Ende füllen den Takt mit: nichts zu beanstanden
    const back = parse(doc([attrs() + bar(), note("E", 5, 2) + cue(note("C", 5, 2)) + lh, bar()]));
    expect(suspiciousMeasures(back)).toEqual([]);
  });

  it("öffnet komprimierte .mxl-Dateien", () => {
    const zip = zipSync({
      "META-INF/container.xml": strToU8('<container><rootfiles><rootfile full-path="lied.xml"/></rootfiles></container>'),
      "lied.xml": strToU8(doc([attrs() + bar()])),
    });
    expect(parseScore(readMusicXml(zip)).notes).toHaveLength(5);
  });

  it("behält bei Gesang mit Klavier nur das Klavier", () => {
    const xml = `<score-partwise><part-list><score-part id="A"><part-name>Gesang</part-name></score-part><score-part id="B"><part-name>Klavier</part-name></score-part></part-list><part id="A"><measure number="1"><attributes><divisions>1</divisions></attributes>${note("G", 4, 4)}</measure></part><part id="B"><measure number="1">${attrs() + bar()}</measure></part></score-partwise>`;
    const d = readMusicXml(strToU8(xml));
    expect(parseScore(d).notes).toHaveLength(5);
    expect(serialize(d)).not.toContain("Gesang");
  });

  it("nimmt zwei einzelne Stimmen als rechte und linke Hand", () => {
    const m = (n: string) => `<measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${n}</measure>`;
    const xml = `<score-partwise><part-list><score-part id="A"/><score-part id="B"/></part-list><part id="A">${m(note("C", 5, 8))}</part><part id="B">${m(note("C", 3, 8))}</part></score-partwise>`;
    expect(parse(xml).notes.map((n) => [n.hand, n.midi, n.duration / TPQ])).toEqual([["rh", 72, 4], ["lh", 48, 4]]);
  });

  it("meldet verständlich, was nicht geht", () => {
    expect(() => parse("<html></html>")).toThrow(ScoreError);
    expect(() => parse("kaputt <")).toThrow(ScoreError);
    expect(() => parse(doc([""]))).toThrow(/keine Noten/);
  });

  it("liest Tempoangaben, sonst gelten 80", () => {
    expect(parse(doc([attrs() + bar()])).tempos).toEqual([{ measure: 0, onset: 0, bpm: 80 }]);
    const metro = `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>60</per-minute></metronome></direction-type></direction>`;
    expect(parse(doc([attrs() + bar("C", metro)])).tempos).toEqual([{ measure: 0, onset: 0, bpm: 90 }]);
    expect(parse(doc([attrs() + bar("C", '<direction><sound tempo="120"/></direction>')])).tempos[0].bpm).toBe(120);
  });

  it("markiert Takte, deren Notenwerte nicht aufgehen, aber keinen Auftakt", () => {
    const pickup = attrs() + note("G", 4, 1) + backup(1) + rest(1, 2, 5);
    const short = note("C", 5, 1).repeat(3) + backup(3) + note("C", 3, 4, { staff: 2, voice: 5 });
    const long = note("C", 5, 1).repeat(5) + backup(5) + note("C", 3, 4, { staff: 2, voice: 5 });
    expect(suspiciousMeasures(parse(doc([pickup, bar(), short, long, bar()])))).toEqual([2, 3]);
  });
});
