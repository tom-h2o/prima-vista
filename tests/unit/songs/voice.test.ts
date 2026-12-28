// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { playOrder } from "@/lib/songs/playback";
import { parseScore } from "@/lib/songs/score";
import { kid, kids, measuresOf, num, parts, readMusicXml } from "@/lib/songs/xml";
import { attrs, bar, doc, note } from "./fixture";

const chord = (s: string) => `<harmony><root><root-step>${s}</root-step></root><kind>major</kind></harmony>`;
/** Gesangsstimme mit eigener Zeiteinteilung (2 je Viertel) über dem Klavier (1 je Viertel) */
function withVoice(voice: string[], piano: string[]) {
  const v = voice.map((m, i) => `<measure number="${i + 1}">${m}</measure>`).join("");
  return new TextEncoder().encode(
    doc(piano)
      .replace("<part-list>", '<part-list><score-part id="V"><part-name>Gesang</part-name></score-part>')
      .replace('<part id="P1">', `<part id="V">${v}</part><part id="P1">`),
  );
}
const voiceAttrs = "<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>";

describe("Klavier mit Gesangsstimme", () => {
  it("behält nur das Klavier und übernimmt Akkorde und Tempo an der richtigen Zählzeit", () => {
    const tempo = '<direction><sound tempo="96"/></direction>';
    const xml = readMusicXml(withVoice([voiceAttrs + tempo + chord("C") + note("E", 5, 4) + chord("G") + note("D", 5, 4)], [attrs() + bar()]));
    expect(parts(xml)).toHaveLength(1);
    const score = parseScore(xml);
    expect(score.notes).toHaveLength(5);
    expect(score.tempos[0].bpm).toBe(96);
    // Zählzeit der Akkorde in Vierteln, gelesen aus dem Klaviertakt
    let at = 0;
    const chords: [string | null | undefined, number][] = [];
    for (const el of kids(measuresOf(parts(xml)[0])[0])) {
      if (el.tagName === "harmony") chords.push([el.querySelector("root-step")?.textContent, at]);
      else if (el.tagName === "backup") at -= num(el, "duration");
      else if ((el.tagName === "note" || el.tagName === "forward") && !kid(el, "chord")) at += num(el, "duration");
    }
    expect(chords).toEqual([["C", 0], ["G", 2]]);
  });

  it("übernimmt Sprungzeichen, die nur über dem Gesang stehen", () => {
    const fine = '<direction><direction-type><words>Fine</words></direction-type><sound fine="yes"/></direction>';
    const dc = '<direction><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes"/></direction>';
    const v = note("E", 5, 8);
    const xml = readMusicXml(withVoice([voiceAttrs + v, v + fine, v + dc], [attrs() + bar(), bar(), bar()]));
    expect(playOrder(parseScore(xml))).toEqual([0, 1, 2, 0, 1]);
  });
});
