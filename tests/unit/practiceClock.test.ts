import { describe, expect, it } from "vitest";
import { IDLE_LIMIT_MS, PracticeClock } from "@/lib/practiceClock";

describe("PracticeClock", () => {
  it("zählt die Zeit zwischen den Antworten zusammen", () => {
    const clock = new PracticeClock(1000);
    expect(clock.tick(3000)).toBe(2000);
    expect(clock.tick(8000)).toBe(7000);
  });

  it("zählt eine lange Pause nur bis zur Grenze", () => {
    const clock = new PracticeClock(0);
    clock.tick(2000);
    expect(clock.tick(2000 + 45 * 60_000)).toBe(2000 + IDLE_LIMIT_MS);
    expect(clock.tick(2000 + 45 * 60_000 + 500)).toBe(2500 + IDLE_LIMIT_MS);
  });
});
