// Klavierton über Web Audio mit Samples (Salamander Grand Piano, über tonejs-instruments).
// Alle kleinen Terzen ein Sample, dazwischen wird per playbackRate transponiert.
// Auf dem iPhone startet Audio erst nach der ersten Berührung (unlock()).

const SAMPLE_NAMES = ["C", "Ds", "Fs", "A"];
const SAMPLE_PCS = [0, 3, 6, 9];
const OCTAVES = [2, 3, 4, 5, 6];

interface Sample {
  midi: number;
  url: string;
}

const SAMPLES: Sample[] = OCTAVES.flatMap((o) =>
  SAMPLE_NAMES.map((n, i) => ({ midi: (o + 1) * 12 + SAMPLE_PCS[i], url: `/samples/${n}${o}.mp3` })),
);

class PianoAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<number, AudioBuffer>();
  private loading: Promise<void> | null = null;
  muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      // iOS: Ton auch bei aktivem Stummschalter des Geräts (Safari 17+)
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        try {
          nav.audioSession.type = "playback";
        } catch {}
      }
      this.ctx = new AC({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Lädt alle Samples, die noch fehlen (darf vor der ersten Berührung passieren). */
  preload(): Promise<void> {
    if (this.loading) return this.loading;
    const missing = SAMPLES.filter((s) => !this.buffers.has(s.midi));
    const ctx = missing.length ? this.ensureContext() : null;
    if (!ctx) return Promise.resolve();
    this.loading = Promise.all(
      missing.map(async (s) => {
        try {
          const res = await fetch(s.url);
          const data = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(data);
          this.buffers.set(s.midi, buf);
        } catch {
          /* Bis zum nächsten Versuch wird das nächstgelegene transponiert */
        }
      }),
    ).then(() => void (this.loading = null));
    return this.loading;
  }

  /** Muss in einem Berührungs-/Klick-Handler aufgerufen werden. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== "running") void ctx.resume();
    // stiller Puffer, damit iOS den Audiokanal freigibt
    const b = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(ctx.destination);
    src.start(0);
    void this.preload();
  }

  /** Sample, das am nächsten an der Tonhöhe liegt */
  private nearest(midi: number): number | null {
    let best: number | null = null;
    for (const m of this.buffers.keys()) {
      if (best === null || Math.abs(m - midi) < Math.abs(best - midi) || (Math.abs(m - midi) === Math.abs(best - midi) && m < best)) best = m;
    }
    return best;
  }

  /* ---------- Songs: Töne mit festem Beginn und fester Länge ---------- */

  private hands: Record<"rh" | "lh", GainNode> | null = null;

  /** Uhr der Tonausgabe in Sekunden */
  now(): number {
    return this.ensureContext()?.currentTime ?? 0;
  }

  /** Eigener Weg für Songs: jede Hand einzeln regelbar, viele Töne zugleich ohne Übersteuern */
  private handBus(ctx: AudioContext) {
    if (!this.hands) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      comp.connect(this.master!);
      const make = () => {
        const g = ctx.createGain();
        g.connect(comp);
        return g;
      };
      this.hands = { rh: make(), lh: make() };
    }
    return this.hands;
  }

  setHand(hand: "rh" | "lh", on: boolean): void {
    const ctx = this.ensureContext();
    if (ctx) this.handBus(ctx)[hand].gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02);
  }

  note(midi: number, when: number, dur: number, hand: "rh" | "lh"): { when: number; stop: () => void } {
    const ctx = this.ensureContext();
    const best = this.nearest(midi);
    if (!ctx) return { when, stop: () => {} };
    if (best === null) return this.synthNote(ctx, midi, when, dur, hand);
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.get(best)!;
    src.playbackRate.value = Math.pow(2, (midi - best) / 12);
    const gain = ctx.createGain();
    const end = when + Math.max(0.08, dur);
    gain.gain.setValueAtTime(0.7, when);
    gain.gain.setTargetAtTime(0, end, 0.12);
    src.connect(gain).connect(this.handBus(ctx)[hand]);
    src.start(when);
    src.stop(end + 0.8);
    return { when, stop: () => this.cut(ctx, src, gain, when) };
  }

  click(when: number, strong: boolean): { when: number; stop: () => void } {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return { when, stop: () => {} };
    const osc = ctx.createOscillator();
    osc.frequency.value = strong ? 1600 : 1100;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(strong ? 0.35 : 0.22, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
    osc.connect(gain).connect(this.master);
    osc.start(when);
    osc.stop(when + 0.08);
    return { when, stop: () => this.cut(ctx, osc, gain, when) };
  }

  /** Bricht einen Ton ab, ohne dass es knackt. */
  private cut(ctx: AudioContext, src: AudioScheduledSourceNode, gain: GainNode, when: number) {
    const now = ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      if (when > now) {
        gain.disconnect();
        src.stop();
      } else {
        gain.gain.setTargetAtTime(0, now, 0.03);
        src.stop(now + 0.2);
      }
    } catch {
      /* schon verklungen */
    }
  }

  play(midi: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    if (ctx.state !== "running") void ctx.resume();
    const best = this.nearest(midi);
    if (best === null) {
      this.synth(ctx, midi);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.get(best)!;
    src.playbackRate.value = Math.pow(2, (midi - best) / 12);
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.9, now);
    gain.gain.setTargetAtTime(0, now + 1.6, 0.35);
    src.connect(gain).connect(this.master);
    src.start(now);
    src.stop(now + 3);
  }

  /** Ersatzklang, solange die Samples fehlen: drei Obertöne auf einen Regler */
  private voices(ctx: AudioContext, midi: number, gain: GainNode, from: number, to: number): OscillatorNode[] {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    return [1, 0.35, 0.12].map((level, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq * (i + 1);
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(gain);
      osc.start(from);
      osc.stop(to);
      return osc;
    });
  }

  private synth(ctx: AudioContext, midi: number) {
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.25, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    gain.connect(this.master!);
    this.voices(ctx, midi, gain, now, now + 1.5);
  }

  private synthNote(ctx: AudioContext, midi: number, when: number, dur: number, hand: "rh" | "lh") {
    const end = when + Math.max(0.08, dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.2, when + 0.01);
    gain.gain.setTargetAtTime(0, end, 0.08);
    gain.connect(this.handBus(ctx)[hand]);
    const oscs = this.voices(ctx, midi, gain, when, end + 0.6);
    return { when, stop: () => oscs.forEach((o) => this.cut(ctx, o, gain, when)) };
  }
}

export const piano = new PianoAudio();
