import { beforeEach, describe, expect, it } from "vitest";
import { SongPlayer, type Sink } from "@/lib/songs/player";
import type { Timeline } from "@/lib/songs/playback";

class Fake implements Sink {
  t = 100;
  log: { kind: string; midi?: number; when: number; dur?: number; stopped?: boolean }[] = [];
  now = () => this.t;
  note(midi: number, when: number, dur: number) {
    const e = { kind: "note", midi, when, dur, stopped: false };
    this.log.push(e);
    return { when, stop: () => void (e.stopped = true) };
  }
  click(when: number) {
    const e = { kind: "click", when, stopped: false };
    this.log.push(e);
    return { when, stop: () => void (e.stopped = true) };
  }
  heard = () => this.log.filter((e) => !e.stopped).map((e) => [e.kind === "click" ? "k" : e.midi, Math.round((e.when - 100) * 100) / 100]);
}

const timeline: Timeline = {
  events: [60, 62, 64, 65].map((midi, i) => ({ t: i, dur: 1, midi, hand: "rh" as const, bar: 0, tick: 0, notes: [] })),
  bars: [{ measure: 0, t: 0, length: 2 }, { measure: 1, t: 2, length: 2 }],
  length: 4,
};
let sink: Fake;
let p: SongPlayer;
let ended = 0;
const run = (seconds: number) => {
  for (let k = 0; k < seconds * 20; k++) {
    sink.t += 0.05;
    p.tick();
  }
};

describe("Wiedergabe", () => {
  beforeEach(() => {
    sink = new Fake();
    ended = 0;
    p = new SongPlayer(sink, () => ended++);
    p.load(timeline, false);
  });

  it("spielt alle Töne zur richtigen Zeit und meldet das Ende", () => {
    p.play(0);
    run(6);
    const start = sink.log[0].when - 100;
    expect(sink.heard().map(([m, w]) => [m, Math.round((Number(w) - start) * 100) / 100])).toEqual([[60, 0], [62, 1], [64, 2], [65, 3]]);
    expect(ended).toBe(1);
    expect(p.playing).toBe(false);
  });

  it("halbes Tempo: doppelte Abstände und Längen", () => {
    p.setRate(0.5);
    p.play(0);
    run(3);
    expect(sink.log[1].when - sink.log[0].when).toBeCloseTo(2);
    expect(sink.log[0].dur).toBeCloseTo(2);
  });

  it("wechselt das Tempo mitten im Stück ohne doppelte oder fehlende Töne", () => {
    p.play(0);
    run(0.95);
    p.setRate(2);
    const at = p.position();
    run(3);
    expect(sink.heard().map((e) => e[0])).toEqual([60, 62, 64, 65]);
    expect(at).toBeGreaterThan(0.8);
  });

  it("zählt vor und beginnt am gewünschten Takt", () => {
    p.play(2, { beats: 4, beat: 0.5 });
    expect(p.position()).toBeLessThanOrEqual(0);
    run(2.5);
    expect(sink.heard().map((e) => e[0])).toEqual(["k", "k", "k", "k", 64]);
    expect(sink.log[4].when - sink.log[0].when).toBeCloseTo(2);
  });

  it("wiederholt eine Schleife lückenlos und ohne neues Vorzählen", () => {
    p.load(timeline, true);
    p.play(0, { beats: 2, beat: 0.5 });
    run(6.6);
    expect(sink.heard().map((e) => e[0])).toEqual(["k", "k", 60, 62, 64, 65, 60, 62]);
    const notes = sink.log.filter((e) => e.kind === "note");
    expect(notes[4].when - notes[3].when).toBeCloseTo(1);
    expect(p.position()).toBeLessThan(4);
    expect(ended).toBe(0);
  });

  it("Pause stoppt klingende und geplante Töne und merkt sich die Stelle", () => {
    p.play(0);
    run(1.5);
    p.pause();
    expect(sink.log.every((e) => e.stopped)).toBe(true);
    const at = p.position();
    run(1);
    expect(p.position()).toBe(at);
  });
});
