// Reihenfolge der Takte (Wiederholungen, Sprünge) und Zeitachse in Sekunden.
import { TPQ, type Hand, type Score } from "./score";

const LIMIT = 5000;

/** Taktnummern (ab 0) in der Reihenfolge, in der sie erklingen. */
export function playOrder(score: Score): number[] {
  const ms = score.measures;
  const groupMax = ms.map((m, i) => {
    if (!m.ending) return 0;
    let a = i;
    let b = i;
    while (a > 0 && ms[a - 1].ending) a--;
    while (b < ms.length - 1 && ms[b + 1].ending) b++;
    return Math.max(...ms.slice(a, b + 1).flatMap((x) => x.ending!));
  });

  const jumpAt = ms.findIndex((m) => m.jump);
  const jump = jumpAt < 0 ? null : ms[jumpAt].jump;
  const segno = ms.findIndex((m) => m.segno);
  const target = jump ? (jump.to === "start" ? 0 : segno) : -1;
  // Das letzte Coda-Zeichen ist das Ziel, das erste der Absprung
  const codas = ms.flatMap((m, i) => (m.coda !== null ? [i] : []));
  const codaStart = codas.find((i) => i > jumpAt) ?? codas.at(-1) ?? -1;
  const explicit = ms.findIndex((m) => m.toCoda !== null);
  const leave = explicit >= 0 ? explicit : (codas.find((i) => i !== codaStart) ?? -1);
  const leaveAt = leave < 0 ? 0 : (ms[leave].toCoda ?? ms[leave].coda ?? 0);
  const useCoda = codaStart >= 0 && leave >= 0 && jump?.al !== "fine";
  const leaveBefore = leaveAt < ms[Math.max(0, leave)].length / 2;

  const out: number[] = [];
  let i = 0;
  let start = 0;
  let pass = 1;
  let jumped = false;
  let afterJump = false;
  const goTo = (to: number) => {
    i = start = to;
    pass = 1;
  };
  while (i < ms.length && out.length < LIMIT) {
    const m = ms[i];
    if (afterJump && useCoda && leaveBefore && i === leave) {
      afterJump = false;
      goTo(codaStart);
      continue;
    }
    if ((m.repeatStart || (i > 0 && ms[i - 1].ending && !m.ending)) && start !== i) {
      start = i;
      pass = 1;
    }
    if (m.ending && !m.ending.includes(afterJump ? groupMax[i] : pass)) {
      i++;
      continue;
    }
    out.push(i);
    if (m.repeatEnd && !afterJump) {
      if (pass < (groupMax[i] || m.repeatEnd)) {
        pass++;
        i = start;
        continue;
      }
      pass = 1;
      start = i + 1;
    }
    if (afterJump && m.fine && jump?.al !== "coda") break;
    if (afterJump && useCoda && !leaveBefore && i === leave) {
      afterJump = false;
      goTo(codaStart);
      continue;
    }
    if (i === jumpAt && !jumped && target >= 0 && target <= i) {
      jumped = afterJump = true;
      goTo(target);
      continue;
    }
    i++;
  }
  return out;
}

export interface PlayEvent {
  t: number;
  dur: number;
  midi: number;
  hand: Hand;
  /** Stelle im Ablauf und Einsatz im Takt */
  bar: number;
  tick: number;
  /** Notenköpfe, die hier angeschlagen werden (Stellen in noteElements()) */
  notes: number[];
}

export interface PlayBar {
  measure: number;
  t: number;
  length: number;
}

export interface Timeline {
  events: PlayEvent[];
  bars: PlayBar[];
  /** Sekunden im Originaltempo */
  length: number;
}

/** Sekunden vom Taktanfang bis zum Tick, mit Tempowechseln im Takt. */
export function secondsInto(score: Score, measure: number, tick: number): number {
  let bpm = score.tempos[0].bpm;
  let at = 0;
  let sec = 0;
  for (const t of score.tempos) {
    if (t.measure > measure || (t.measure === measure && t.onset >= tick)) break;
    if (t.measure === measure && t.onset > at) {
      sec += ((t.onset - at) / TPQ) * (60 / bpm);
      at = t.onset;
    }
    bpm = t.bpm;
  }
  return sec + ((tick - at) / TPQ) * (60 / bpm);
}

/** Umkehrung von secondsInto: Tick zu einer Zeit im Takt. */
export function tickAt(score: Score, measure: number, sec: number): number {
  let lo = 0;
  let hi = score.measures[measure].length;
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (secondsInto(score, measure, mid) < sec) lo = mid;
    else hi = mid;
  }
  return hi;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

export function buildTimeline(score: Score, loop?: { from: number; to: number } | null): Timeline {
  const order = loop ? Array.from({ length: loop.to - loop.from + 1 }, (_, k) => loop.from + k) : playOrder(score);
  const perMeasure = new Map<number, typeof score.notes>();
  for (const n of score.notes) if (n.midi !== null) perMeasure.set(n.measure, [...(perMeasure.get(n.measure) ?? []), n]);

  const events: PlayEvent[] = [];
  const bars: PlayBar[] = [];
  const held = new Map<string, PlayEvent>();
  let t = 0;
  for (const measure of order) {
    const length = secondsInto(score, measure, score.measures[measure].length);
    bars.push({ measure, t, length });
    const started = new Map<string, PlayEvent>();
    for (const n of (perMeasure.get(measure) ?? []).slice().sort((a, b) => a.onset - b.onset)) {
      const key = `${n.hand}:${n.midi}`;
      const from = t + secondsInto(score, measure, n.onset);
      const to = t + secondsInto(score, measure, n.onset + n.duration);
      let e = n.tieStop ? held.get(key) : undefined;
      if (e && near(e.t + e.dur, from)) e.dur = to - e.t;
      else {
        // derselbe Ton in zwei Stimmen klingt nur einmal
        const twin = started.get(`${key}:${n.onset}`);
        if (twin) {
          twin.dur = Math.max(twin.dur, to - from);
          twin.notes.push(n.index);
          e = twin;
        } else events.push((e = { t: from, dur: to - from, midi: n.midi!, hand: n.hand, bar: bars.length - 1, tick: n.onset, notes: [n.index] }));
        started.set(`${key}:${n.onset}`, e);
      }
      if (n.tieStart) held.set(key, e);
      else if (n.tieStop) held.delete(key);
    }
    t += length;
  }
  events.sort((a, b) => a.t - b.t);
  return { events, bars, length: t };
}
