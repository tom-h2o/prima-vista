import { describe, expect, it } from "vitest";
import { findSystems } from "@/lib/songs/staves";

/** Malt eine Seite: Notenzeilen (oberste Linie) und senkrechte Verbindungen links */
function page(w: number, h: number, staves: number[], links: [number, number][], o: { gap?: number; slope?: number } = {}) {
  const gap = o.gap ?? 20;
  const px = new Uint8Array(w * h).fill(255);
  const dot = (x: number, y: number) => {
    const yy = Math.round(y + (o.slope ?? 0) * (x - w / 2));
    for (let k = 0; k < 2; k++) if (yy + k >= 0 && yy + k < h) px[(yy + k) * w + x] = 0;
  };
  for (const s of staves) for (let l = 0; l < 5; l++) for (let x = 100; x < w - 100; x++) dot(x, s + l * gap);
  for (const [a, b] of links) for (let y = a; y < b; y++) for (let k = 0; k < 3; k++) dot(100 + k, y);
  return { data: px, width: w, height: h };
}

describe("Notensysteme finden", () => {
  it("fasst zwei verbundene Zeilen zu einem System zusammen", () => {
    const s = findSystems(page(1200, 1600, [200, 400, 900, 1100], [[200, 480], [900, 1180]]));
    expect(s).toHaveLength(2);
    expect(s[0].staves).toBe(2);
    expect(s[0].top).toBeLessThan(200 - 60);
    expect(s[0].bottom).toBeGreaterThan(480 + 40);
    expect(s[0].bottom).toBeLessThan(900);
  });
  it("erkennt Gesang mit Klavier als ein System mit drei Zeilen", () => {
    const s = findSystems(page(1200, 1600, [200, 400, 560, 1000, 1200, 1360], [[200, 640], [1000, 1440]]));
    expect(s.map((x) => x.staves)).toEqual([3, 3]);
  });
  it("kommt mit einem leicht schiefen Scan zurecht", () => {
    const s = findSystems(page(1200, 1600, [200, 400, 900, 1100], [[200, 480], [900, 1180]], { slope: 0.015 }));
    expect(s.map((x) => x.staves)).toEqual([2, 2]);
  });
  it("findet auf einer Textseite nichts", () => {
    expect(findSystems(page(1200, 1600, [], []))).toEqual([]);
  });
});
