// Wo auf dem gezeichneten Notenblatt was steht: Takte, Zählzeiten und einzelne Noten in Pixeln.
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { TPQ } from "./values";
import type { Score } from "./score";

export interface MeasureBox {
  system: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Einsätze mit ihrer Position, aufsteigend */
  beats: { tick: number; x: number }[];
}
export interface NoteBox {
  index: number;
  x: number;
  y: number;
}
export interface ScoreLayout {
  measures: MeasureBox[];
  notes: NoteBox[];
  systems: { top: number; bottom: number }[];
}

export function readLayout(osmd: OpenSheetMusicDisplay, score: Score): ScoreLayout {
  const unit = 10 * osmd.Zoom;
  const measures: MeasureBox[] = [];
  const notes: NoteBox[] = [];
  const systems: ScoreLayout["systems"] = [];
  const seen = new Map<object, number>();
  const byMeasure = new Map<number, Score["notes"]>();
  for (const n of score.notes) byMeasure.set(n.measure, [...(byMeasure.get(n.measure) ?? []), n]);

  osmd.GraphicSheet.MeasureList.forEach((staves, i) => {
    const drawn = staves.filter((m) => m?.ParentStaffLine);
    if (!drawn.length) return;
    const sys = drawn[0].ParentMusicSystem;
    const top = drawn[0].ParentStaffLine.PositionAndShape.AbsolutePosition.y * unit;
    const bottom = (drawn.at(-1)!.ParentStaffLine.PositionAndShape.AbsolutePosition.y + 4) * unit;
    if (!seen.has(sys)) {
      seen.set(sys, systems.length);
      const shape = sys.PositionAndShape;
      systems.push({
        top: Math.min(top, (shape.AbsolutePosition.y + shape.BorderTop) * unit),
        bottom: Math.max(bottom, (shape.AbsolutePosition.y + shape.BorderBottom) * unit),
      });
    }
    const box = drawn[0].PositionAndShape;
    const left = box.AbsolutePosition.x * unit;
    const beats = new Map<number, number>();
    const mine = byMeasure.get(i) ?? [];
    staves.forEach((m, staff) => {
      if (!m) return;
      for (const e of m.staffEntries) {
        const tick = Math.round(e.relInMeasureTimestamp.RealValue * 4 * TPQ);
        const x = e.PositionAndShape.AbsolutePosition.x * unit;
        if (e.graphicalVoiceEntries.length) beats.set(tick, Math.min(beats.get(tick) ?? Infinity, x));
        for (const v of e.graphicalVoiceEntries)
          for (const g of v.notes) {
            const src = g.sourceNote;
            if (src.IsGraceNote) continue;
            const midi = src.isRest() ? null : src.halfTone + 12;
            const hit = mine.find((n) => n.midi === midi && Math.abs(n.onset - tick) < 4 && (n.hand === "rh" ? 0 : 1) === Math.min(staff, 1) && !notes.some((o) => o.index === n.index));
            if (hit) notes.push({ index: hit.index, x: g.PositionAndShape.AbsolutePosition.x * unit, y: g.PositionAndShape.AbsolutePosition.y * unit });
          }
      }
    });
    measures[i] = {
      system: seen.get(sys)!,
      left,
      right: left + box.Size.width * unit,
      top,
      bottom,
      beats: [...beats].map(([tick, x]) => ({ tick, x })).sort((a, b) => a.tick - b.tick),
    };
  });
  return { measures, notes, systems };
}

/** x-Position eines Zeitpunkts im Takt, zwischen den Noten gleichmäßig */
export function xAt(m: MeasureBox, tick: number, length: number): number {
  const pts = m.beats.length ? m.beats : [{ tick: 0, x: m.left }];
  if (tick <= pts[0].tick) return pts[0].x;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1] ?? { tick: length, x: m.right };
    if (tick < b.tick) return a.x + ((b.x - a.x) * (tick - a.tick)) / (b.tick - a.tick);
  }
  return m.right;
}

export function pick(l: ScoreLayout, x: number, y: number): { measure: number; note: number | null } | null {
  let sys = 0;
  let best = Infinity;
  l.systems.forEach((s, i) => {
    const d = y < s.top ? s.top - y : y > s.bottom ? y - s.bottom : 0;
    if (d < best) [best, sys] = [d, i];
  });
  const measure = l.measures.findIndex((m) => m?.system === sys && x >= m.left && x <= m.right);
  if (measure < 0) return null;
  let note: number | null = null;
  let near = 26;
  for (const n of l.notes) {
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < near) [near, note] = [d, n.index];
  }
  return { measure, note };
}
