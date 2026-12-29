// Mitspielen: Welche Tasten sind wann dran, was übernimmt die App, und wie lief es?
import type { SongSpot } from "../types";
import type { PlayBar, Timeline } from "./playback";
import type { Hand } from "./score";

/** Töne, die so dicht beieinander liegen (Ticks), gehören zu einem Griff; Triolen runden leicht verschieden. */
const SAME = 4;
/** So viele falsche Töne bei einem Griff, dann hilft die App */
const WRONG_UNTIL_HELP = 2;
const MAX_SPOTS = 5;
const MAX_SPOT_BARS = 4;

export interface PracticeStep {
  /** Sekunden im Originaltempo */
  t: number;
  /** Stelle im Ablauf (mit Wiederholungen) und Takt im Notenblatt */
  bar: number;
  measure: number;
  tick: number;
  /** Tasten, die gedrückt werden müssen, aufsteigend */
  wanted: number[];
  /** Notenköpfe dazu */
  notes: { index: number; midi: number }[];
}
export interface AutoNote {
  t: number;
  dur: number;
  midi: number;
  hand: Hand;
  /** Eigener Ton, den das Keyboard nicht hat: spielt die App auch ohne Begleitung */
  always: boolean;
}
export interface PracticePlan {
  steps: PracticeStep[];
  autos: AutoNote[];
  bars: PlayBar[];
  length: number;
}

export function buildPractice(timeline: Timeline, hands: Record<Hand, boolean>, keys: { low: number; high: number }): PracticePlan {
  const steps: PracticeStep[] = [];
  const autos: AutoNote[] = [];
  for (const e of timeline.events) {
    const mine = hands[e.hand];
    if (!mine || e.midi < keys.low || e.midi > keys.high) {
      autos.push({ t: e.t, dur: e.dur, midi: e.midi, hand: e.hand, always: mine });
      continue;
    }
    let step = steps.at(-1);
    if (!step || step.bar !== e.bar || e.tick - step.tick >= SAME)
      steps.push((step = { t: e.t, bar: e.bar, measure: timeline.bars[e.bar].measure, tick: e.tick, wanted: [], notes: [] }));
    if (!step.wanted.includes(e.midi)) step.wanted.push(e.midi);
    step.notes.push(...e.notes.map((index) => ({ index, midi: e.midi })));
  }
  for (const s of steps) s.wanted.sort((a, b) => a - b);
  autos.sort((a, b) => a.t - b.t || a.midi - b.midi);
  return { steps, autos, bars: timeline.bars, length: timeline.length };
}

/** Töne der App ab `from` (einschließlich) bis `to`, mit Abstand zu `from` in Sekunden. */
export function autosBetween(plan: PracticePlan, from: number, to: number, accompany: boolean): (AutoNote & { after: number })[] {
  const eps = 0.005;
  return plan.autos
    .filter((a) => a.t >= from - eps && a.t < to - eps && (accompany || a.always))
    .map((a) => ({ ...a, after: Math.max(0, a.t - from) }));
}

export interface PracticeSummary {
  /** Griffe insgesamt und davon ohne Fehler und Hilfe */
  total: number;
  clean: number;
  percent: number;
  /** falsche Töne */
  errors: number;
  spots: SongSpot[];
}

export type PressResult = "hit" | "wrong" | "ignored" | "next" | "end";

export class PracticeRun {
  readonly hits = new Set<number>();
  private wrong = 0;
  private helped = false;
  private total = 0;
  private clean = 0;
  private errors = 0;
  /** Wie sehr ein Takt gehakt hat */
  private trouble = new Map<number, number>();
  private over = false;

  constructor(
    readonly plan: PracticePlan,
    public at = 0,
  ) {}

  get step(): PracticeStep {
    return this.plan.steps[this.at];
  }
  get needsHelp(): boolean {
    return this.helped || this.wrong >= WRONG_UNTIL_HELP;
  }

  press(midi: number): PressResult {
    if (this.over || this.hits.has(midi)) return "ignored";
    if (!this.step.wanted.includes(midi)) {
      this.wrong++;
      this.errors++;
      this.addTrouble(1);
      return "wrong";
    }
    this.hits.add(midi);
    if (this.hits.size < this.step.wanted.length) return "hit";
    this.total++;
    if (!this.stuck) this.clean++;
    if (this.at === this.plan.steps.length - 1) {
      this.over = true;
      return "end";
    }
    this.at++;
    this.hits.clear();
    this.wrong = 0;
    this.helped = false;
    return "next";
  }

  /** Zu lange gezögert: Notennamen zeigen */
  help(): void {
    if (this.over || this.helped) return;
    this.helped = true;
    this.addTrouble(2);
  }

  private get stuck() {
    return this.wrong > 0 || this.helped;
  }
  private addTrouble(n: number) {
    const m = this.step.measure;
    this.trouble.set(m, (this.trouble.get(m) ?? 0) + n);
  }

  summary(): PracticeSummary {
    // Wer an einem Griff hängen bleibt und aufhört, bekommt ihn mitgezählt
    const total = this.total + (!this.over && this.stuck ? 1 : 0);
    return { total, clean: this.clean, percent: total ? Math.floor((this.clean / total) * 100) : 0, errors: this.errors, spots: this.spots() };
  }

  private spots(): SongSpot[] {
    const found: (SongSpot & { weight: number })[] = [];
    for (const [m, weight] of [...this.trouble].sort((a, b) => a[0] - b[0])) {
      const last = found.at(-1);
      if (last && m === last.to + 1 && m - last.from < MAX_SPOT_BARS) {
        last.to = m;
        last.weight += weight;
      } else found.push({ from: m, to: m, weight });
    }
    return found
      .sort((a, b) => b.weight - a.weight || a.from - b.from)
      .slice(0, MAX_SPOTS)
      .map(({ from, to }) => ({ from, to }));
  }
}
