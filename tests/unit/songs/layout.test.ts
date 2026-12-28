import { describe, expect, it } from "vitest";
import { pick, xAt, type ScoreLayout } from "@/lib/songs/layout";

const m = (system: number, left: number) => ({ system, left, right: left + 100, top: system * 200, bottom: system * 200 + 100, beats: [{ tick: 0, x: left + 20 }, { tick: 960, x: left + 60 }] });
const layout: ScoreLayout = {
  measures: [m(0, 0), m(0, 100), m(1, 0)],
  systems: [{ top: 0, bottom: 100 }, { top: 200, bottom: 300 }],
  notes: [{ index: 7, x: 120, y: 50 }],
};

describe("Position auf dem Notenblatt", () => {
  it("läuft zwischen den Noten gleichmäßig bis zum Taktstrich", () => {
    expect([0, 480, 960, 1440, 1920].map((t) => xAt(layout.measures[0], t, 1920))).toEqual([20, 40, 60, 80, 100]);
  });
  it("findet Takt und Note unter dem Finger", () => {
    expect(pick(layout, 125, 55)).toEqual({ measure: 1, note: 7 });
    expect(pick(layout, 50, 190)).toEqual({ measure: 2, note: null });
    expect(pick(layout, 999, 50)).toBeNull();
  });
});
