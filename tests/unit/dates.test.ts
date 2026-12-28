import { describe, expect, it } from "vitest";
import { addDays, computeStreak, bestStreak } from "@/lib/dates";

describe("Serie", () => {
  it("zählt Tage in Folge mit erreichtem Ziel", () => {
    const d = new Set(["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"]);
    expect(computeStreak(d, "2026-11-20")).toBe(4);
  });
  it("läuft weiter, wenn heute noch nicht geübt wurde", () => {
    const d = new Set(["2026-11-18", "2026-11-19"]);
    expect(computeStreak(d, "2026-11-20")).toBe(2);
  });
  it("reißt bei einem Tag ohne Ziel ab", () => {
    const d = new Set(["2026-11-17", "2026-11-19"]);
    expect(computeStreak(d, "2026-11-20")).toBe(1);
    expect(computeStreak(d, "2026-11-21")).toBe(0);
    expect(bestStreak(d)).toBe(1);
  });
  it("addDays über Monatsgrenzen", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
