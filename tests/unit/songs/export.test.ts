// @vitest-environment jsdom
import { expect, test } from "vitest";
import { exportXml, fileName } from "@/lib/songs/export";
import { parseScore } from "@/lib/songs/score";
import { kids, parseXml, readMusicXml, serialize } from "@/lib/songs/xml";
import { attrs, bar, doc } from "./fixture";

const plain = doc([attrs() + bar("C"), bar("D")]);
const names = { title: "Für Elise & mehr", composer: "Ludwig <van> Beethoven" };
const read = (xml: string) => readMusicXml(new TextEncoder().encode(xml));

test("die Datei trägt Titel und Komponist an der Stelle, die andere Programme erwarten", () => {
  const out = parseXml(exportXml(parseXml(plain), names));
  expect(out.querySelector("work > work-title")?.textContent).toBe("Für Elise & mehr");
  expect(out.querySelector('identification > creator[type="composer"]')?.textContent).toBe("Ludwig <van> Beethoven");
  expect(kids(out.documentElement).map((e) => e.tagName)).toEqual(["work", "identification", "part-list", "part"]);
});

test("die App liest ihren eigenen Export mit denselben Noten wieder ein", () => {
  expect(parseScore(read(exportXml(parseXml(plain), names)))).toEqual(parseScore(read(plain)));
});

test("alte Namen verschwinden, alles andere bleibt", () => {
  const old = plain.replace(
    "<part-list>",
    `<work><work-number>op. 1</work-number><work-title>Alt</work-title></work><movement-title>Alt</movement-title>
     <identification><creator type="composer">Wer</creator><creator type="lyricist">Dichterin</creator><rights>Frei</rights></identification>
     <credit page="1"><credit-type>title</credit-type><credit-words>Alt</credit-words></credit>
     <credit page="1"><credit-words>Wer</credit-words></credit>
     <credit page="1"><credit-words>Verlag</credit-words></credit><part-list>`,
  );
  const source = parseXml(old);
  const before = serialize(source);
  const out = parseXml(exportXml(source, { title: "Neu", composer: "" }));
  expect(out.documentElement.textContent).not.toMatch(/Alt|Wer/);
  expect(out.querySelector("work-title")?.textContent).toBe("Neu");
  for (const keep of ["op. 1", "Dichterin", "Frei", "Verlag"]) expect(out.documentElement.textContent).toContain(keep);
  expect(serialize(source)).toBe(before); // die angezeigten Noten bleiben unberührt
});

test("die Kopfzeile nennt UTF-8, auch wenn das Original anders gespeichert war", () => {
  const out = exportXml(parseXml(plain.replace('encoding="UTF-8"', 'encoding="UTF-16" standalone="no"')), names);
  expect(out.match(/<\?xml[^>]*>/g)).toEqual(['<?xml version="1.0" encoding="UTF-8"?>']);
});

test("Dateinamen passen auf jedes Gerät", () => {
  expect(fileName("Für Elise", "pdf")).toBe("Für Elise.pdf");
  expect(fileName('AC/DC: "Live"?\n', "musicxml")).toBe("AC DC Live.musicxml");
  expect(fileName("...", "pdf")).toBe("Noten.pdf");
  expect(fileName("x".repeat(200), "pdf").length).toBeLessThanOrEqual(104);
});
