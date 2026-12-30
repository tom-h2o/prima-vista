import { expect, it } from "vitest";
import { fitImages, MAX_IMAGE_CHARS } from "@/lib/songs/fitImages";

/** Bildgröße, die mit Qualität und Maßstab schrumpft */
const encoder = (size: number, calls: [number, number][] = []) => (quality: number, scale: number) => {
  calls.push([quality, scale]);
  return ["x".repeat(Math.round(size * quality * scale * scale)), "y"];
};

it("lässt normale Seiten in voller Qualität", () => {
  const calls: [number, number][] = [];
  expect(fitImages(encoder(2_000_000, calls))).toHaveLength(2);
  expect(calls).toEqual([[0.85, 1]]);
});

it("verkleinert, bis die Seite in eine Anfrage passt", () => {
  for (const size of [6_000_000, 9_000_000, 14_000_000]) {
    const sum = fitImages(encoder(size)).join("").length;
    expect(sum).toBeLessThanOrEqual(MAX_IMAGE_CHARS);
    expect(sum).toBeGreaterThan(1_000_000);
  }
});

it("meldet verständlich, wenn nichts mehr hilft", () => {
  expect(() => fitImages(encoder(500_000_000))).toThrow(/zu groß/);
});
