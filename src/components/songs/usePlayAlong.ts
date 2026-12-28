"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { piano } from "@/lib/audio";
import { inputBus } from "@/lib/input";
import { PracticeClock } from "@/lib/practiceClock";
import type { Timeline } from "@/lib/songs/playback";
import { autosBetween, buildPractice, PracticeRun, type PracticePlan, type PracticeStep, type PracticeSummary } from "@/lib/songs/practice";
import type { Spot } from "./useSongPlayer";
import { useWakeLock } from "./useWakeLock";

/** So lange darf man zögern, bevor die Notennamen erscheinen; dazu kommt die Zeit bis zum Einsatz */
const PATIENCE = 5;
const WRONG_SHOWN_MS = 900;
/** So viele fehlerfreie Durchgänge hintereinander, dann sitzt eine Schleife */
export const LAPS_TO_MASTER = 3;

interface Options {
  timeline: Timeline;
  looping: boolean;
  rh: boolean;
  lh: boolean;
  keys: { low: number; high: number };
  accompany: boolean;
  /** Tempo in Prozent, für die Begleitung */
  tempo: number;
  /** Übungszeit und, nach einem ganzen Durchgang, das Ergebnis */
  onRun: (run: { durationMs: number; summary: PracticeSummary | null }) => void;
}

export interface Laps {
  done: number;
  errors: number;
  /** fehlerfrei hintereinander */
  streak: number;
}
export interface PlayAlongView {
  active: boolean;
  step: PracticeStep | null;
  hits: number[];
  help: boolean;
  wrong: number | null;
  laps: Laps;
  /** In diesem Abschnitt gibt es für die gewählte Hand nichts zu spielen */
  empty: boolean;
  result: { summary: PracticeSummary; whole: boolean } | null;
}
const IDLE: PlayAlongView = { active: false, step: null, hits: [], help: false, wrong: null, laps: { done: 0, errors: 0, streak: 0 }, empty: false, result: null };

interface Live {
  plan: PracticePlan;
  run: PracticeRun;
  whole: boolean;
  laps: Laps;
  clock: PracticeClock;
  /** schon gemeldete Übungszeit */
  banked: number;
}

/** Mitspielen auf dem Keyboard: wartet auf die richtigen Tasten, begleitet und wertet aus. */
export function usePlayAlong(options: Options) {
  const [view, setView] = useState(IDLE);
  const live = useRef<Live | null>(null);
  const opts = useRef(options);
  opts.current = options;
  const sounding = useRef<{ when: number; stop: () => void }[]>([]);
  const helpTimer = useRef(0);
  const wrongTimer = useRef(0);
  const startNext = useRef(false);

  /** Noch nicht erklungene Begleitung zurücknehmen; was schon klingt, klingt aus. */
  const hush = useCallback(() => {
    const now = piano.now();
    sounding.current.forEach((h) => h.when > now && h.stop());
    sounding.current = [];
  }, []);
  const accompanyFrom = useCallback((l: Live, from: number, to: number, delay = 0) => {
    const rate = opts.current.tempo / 100;
    const now = piano.now() + 0.01;
    for (const a of autosBetween(l.plan, from, to, opts.current.accompany)) sounding.current.push(piano.note(a.midi, now + (delay + a.after) / rate, a.dur / rate, a.hand));
  }, []);

  const show = useCallback((l: Live, patch: Partial<PlayAlongView> = {}) => {
    setView((v) => ({ ...v, active: true, step: l.run.step, hits: [...l.run.hits], help: l.run.needsHelp, laps: l.laps, ...patch }));
  }, []);

  /** Neuer Griff: Hilfe erst, wenn er nach der Pause davor lange genug fällig ist */
  const armHelp = useCallback(
    (l: Live, gap: number) => {
      clearTimeout(helpTimer.current);
      helpTimer.current = window.setTimeout(
        () => {
          l.run.help();
          show(l);
        },
        (PATIENCE + gap / (opts.current.tempo / 100)) * 1000,
      );
    },
    [show],
  );

  const bank = useCallback((l: Live, summary: PracticeSummary | null) => {
    const total = l.clock.tick(performance.now());
    const durationMs = Math.round(total - l.banked);
    l.banked = total;
    if (durationMs > 0 || summary) opts.current.onRun({ durationMs, summary });
  }, []);

  /** Beendet das Mitspielen. "quiet" ohne Auswertung */
  const end = useCallback(
    (how: "done" | "stopped" | "quiet") => {
      const l = live.current;
      if (!l) return;
      live.current = null;
      clearTimeout(helpTimer.current);
      if (how !== "done") hush();
      const summary = l.run.summary();
      const whole = how === "done" && l.whole;
      bank(l, whole ? summary : null);
      const evaluate = how !== "quiet" && !opts.current.looping && summary.total > 0;
      setView({ ...IDLE, result: evaluate ? { summary, whole } : null });
    },
    [bank, hush],
  );

  /** Beginnt bei einem Takt (Stelle im Ablauf). */
  const start = useCallback(
    (bar: number) => {
      const o = opts.current;
      const old = live.current;
      if (old) bank(old, null);
      hush();
      void piano.preload();
      const plan = buildPractice(o.timeline, { rh: o.rh, lh: o.lh }, o.keys);
      const at = plan.steps.findIndex((s) => s.bar >= bar);
      if (at < 0) {
        live.current = null;
        clearTimeout(helpTimer.current);
        return setView({ ...IDLE, empty: true });
      }
      const l: Live = { plan, run: new PracticeRun(plan, at), whole: at === 0 && !o.looping, laps: IDLE.laps, clock: new PracticeClock(performance.now()), banked: 0 };
      live.current = l;
      const from = plan.bars[bar].t;
      accompanyFrom(l, from, l.run.step.t);
      armHelp(l, l.run.step.t - from);
      setView({ ...IDLE, active: true, step: l.run.step });
    },
    [accompanyFrom, armHelp, bank, hush],
  );

  // Hört immer zu, damit auch ein Tastendruck gleich nach dem Start zählt
  useEffect(() => {
    return inputBus.subscribe(({ midi, source, at }) => {
      const l = live.current;
      if (!l || source !== "midi") return;
      l.clock.tick(at);
      const { step } = l.run;
      const result = l.run.press(midi);
      if (result === "ignored") return;
      if (result === "wrong") {
        clearTimeout(wrongTimer.current);
        wrongTimer.current = window.setTimeout(() => setView((v) => ({ ...v, wrong: null })), WRONG_SHOWN_MS);
        return show(l, { wrong: midi });
      }
      if (result === "hit") return show(l);

      hush();
      if (result === "next") {
        accompanyFrom(l, step.t, l.run.step.t);
        armHelp(l, l.run.step.t - step.t);
        return show(l, { wrong: null });
      }
      accompanyFrom(l, step.t, l.plan.length);
      if (!opts.current.looping) return end("done");
      // Schleife: gleich noch einmal von vorn
      const { total, clean, errors } = l.run.summary();
      l.laps = { done: l.laps.done + 1, errors, streak: clean === total ? l.laps.streak + 1 : 0 };
      l.run = new PracticeRun(l.plan);
      const rest = l.plan.length - step.t;
      accompanyFrom(l, 0, l.run.step.t, rest);
      armHelp(l, rest + l.run.step.t);
      show(l, { wrong: null });
    });
  }, [accompanyFrom, armHelp, end, hush, show]);

  // Andere Noten, Hände oder Schleife: alter Lauf passt nicht mehr
  const { timeline, rh, lh, keys } = options;
  useEffect(() => {
    end("quiet");
    setView(IDLE);
    if (startNext.current) {
      startNext.current = false;
      start(0);
    }
  }, [timeline, rh, lh, keys, end, start]);

  // Seite verlassen oder schließen: geübte Zeit nicht verlieren
  useEffect(() => {
    const save = () => live.current && bank(live.current, null);
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      clearTimeout(wrongTimer.current);
      end("quiet");
    };
  }, [bank, end]);

  useWakeLock(view.active);

  const spot = useCallback((): Spot => {
    const s = live.current?.run.step;
    return { measure: s?.measure ?? 0, tick: s?.tick ?? 0, count: null };
  }, []);

  return {
    view,
    spot,
    start,
    stop: useCallback(() => end("stopped"), [end]),
    quit: useCallback(() => {
      end("quiet");
      setView(IDLE);
    }, [end]),
    /** Los, sobald der neue Abschnitt übernommen ist */
    startAfterChange: useCallback(() => void (startNext.current = true), []),
  };
}
