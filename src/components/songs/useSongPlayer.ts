"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { piano } from "@/lib/audio";
import { buildTimeline, tickAt } from "@/lib/songs/playback";
import { SongPlayer } from "@/lib/songs/player";
import type { Score } from "@/lib/songs/score";

export interface Spot {
  measure: number;
  tick: number;
  /** Beim Vorzählen: welche Zählzeit gerade dran ist */
  count: number | null;
}

/** Tempo, das an einer Stelle gilt (Viertel pro Minute) */
export const bpmAt = (score: Score, measure: number) => score.tempos.filter((t) => t.measure < measure || (t.measure === measure && t.onset === 0)).at(-1)?.bpm ?? score.tempos[0].bpm;

export function useSongPlayer(score: Score, loop: { from: number; to: number } | null, settings: { tempo: number; rh: boolean; lh: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const timeline = useMemo(() => buildTimeline(score, loop), [score, loop]);
  /** Hier geht es beim nächsten Start los */
  const start = useRef({ t: 0, measure: 0 });
  const counting = useRef<{ from: number; lead: number; beat: number } | null>(null);
  const wanted = useRef(0);

  const player = useRef<SongPlayer | null>(null);
  player.current ??= new SongPlayer(piano, () => {
    setPlaying(false);
    start.current = { t: 0, measure: 0 };
  });
  const p = player.current;

  // Neue Noten oder Schleife: anhalten und an derselben Stelle bleiben
  useEffect(() => {
    wanted.current++;
    p.load(timeline, !!loop);
    setPlaying(false);
    counting.current = null;
    const bar = timeline.bars.find((b) => b.measure === start.current.measure) ?? timeline.bars[0];
    start.current = { t: bar.t, measure: bar.measure };
  }, [p, timeline, loop]);

  useEffect(() => p.setRate(settings.tempo / 100), [p, settings.tempo]);
  useEffect(() => piano.setHand("rh", settings.rh), [settings.rh]);
  useEffect(() => piano.setHand("lh", settings.lh), [settings.lh]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => p.tick(), 50);
    // Bildschirm an lassen, solange gespielt wird
    let lock: WakeLockSentinel | null = null;
    let over = false;
    navigator.wakeLock?.request("screen").then(
      (l) => (over ? void l.release() : void (lock = l)),
      () => {},
    );
    return () => {
      over = true;
      clearInterval(timer);
      void lock?.release();
    };
  }, [playing, p]);

  const barIndex = useCallback(
    (t: number) => {
      let lo = 0;
      let hi = timeline.bars.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (timeline.bars[mid].t <= t + 1e-6) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    },
    [timeline],
  );

  const pause = useCallback(() => {
    wanted.current++;
    if (p.playing) {
      const t = Math.max(0, p.position());
      p.pause();
      const from = counting.current && t < counting.current.from ? counting.current.from : t;
      // Weiter geht es am Anfang des Taktes, damit das Vorzählen passt
      const bar = timeline.bars[barIndex(from)];
      start.current = { t: bar.t, measure: bar.measure };
    }
    counting.current = null;
    setPlaying(false);
    setLoading(false);
  }, [p, timeline, barIndex]);

  const begin = useCallback(
    async (countIn: boolean) => {
      piano.unlock();
      const mine = ++wanted.current;
      setLoading(true);
      await piano.preload();
      if (mine !== wanted.current) return;
      setLoading(false);
      const { t, measure } = start.current;
      const m = score.measures[measure];
      const beat = (60 / bpmAt(score, measure)) * (4 / m.beatType);
      counting.current = countIn ? { from: t, lead: m.beats * beat, beat } : null;
      p.play(t, countIn ? { beats: m.beats, beat } : undefined);
      setPlaying(true);
    },
    [p, score],
  );

  /** Springt zu einem Takt; läuft gerade Musik, spielt sie von dort weiter. */
  const seek = useCallback(
    (measure: number) => {
      const bar = timeline.bars.find((b) => b.measure === measure);
      if (!bar) return;
      const was = p.playing;
      start.current = { t: bar.t, measure };
      if (was) void begin(false);
    },
    [p, timeline, begin],
  );

  const spot = useCallback((): Spot => {
    if (!p.playing) return { measure: start.current.measure, tick: 0, count: null };
    let t = p.position();
    let count: number | null = null;
    const c = counting.current;
    if (c) {
      if (t < c.from - 1e-3) {
        count = Math.max(1, Math.floor((t - (c.from - c.lead)) / c.beat + 1e-6) + 1);
        t = c.from;
      } else counting.current = null;
    }
    const bar = timeline.bars[barIndex(t)];
    return { measure: bar.measure, tick: tickAt(score, bar.measure, t - bar.t), count };
  }, [p, timeline, score, barIndex]);

  useEffect(() => {
    const hide = () => document.hidden && pause();
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [pause]);
  useEffect(() => () => p.pause(), [p]);

  return { playing, loading, timeline, spot, seek, pause, toggle: () => (p.playing || loading ? pause() : void begin(true)) };
}
