// Spielt eine Zeitachse ab: plant Töne kurz im Voraus auf der Uhr der Tonausgabe, damit nichts wackelt.
import type { Hand } from "./score";
import type { PlayEvent, Timeline } from "./playback";

export interface Handle {
  when: number;
  stop: () => void;
}
export interface Sink {
  now: () => number;
  note: (midi: number, when: number, dur: number, hand: Hand) => Handle;
  click: (when: number, strong: boolean) => Handle;
}

const AHEAD = 0.3;
const LEAD = 0.1;

export class SongPlayer {
  playing = false;
  private events: PlayEvent[] = [];
  private length = 0;
  private loop = false;
  private rate = 1;
  /** Zu dieser Uhrzeit war die Wiedergabe an dieser Stelle (läuft in Schleifen über die Länge hinaus). */
  private anchor = { time: 0, pos: 0 };
  private next = 0;
  private lap = 0;
  private clicks: { pos: number; strong: boolean }[] = [];
  private handles: Handle[] = [];

  constructor(
    private sink: Sink,
    private onEnd: () => void,
  ) {}

  load(t: Timeline, loop: boolean) {
    this.stopAll();
    this.playing = false;
    this.events = t.events;
    this.length = t.length;
    this.loop = loop;
    this.anchor = { time: this.sink.now(), pos: 0 };
  }

  private raw(): number {
    return this.playing ? this.anchor.pos + (this.sink.now() - this.anchor.time) * this.rate : this.anchor.pos;
  }

  /** Stelle in Sekunden (Originaltempo); beim Vorzählen vor dem Startpunkt. */
  position(): number {
    const p = this.raw();
    return this.loop && p >= this.length && this.length > 0 ? p % this.length : Math.min(p, this.length);
  }

  play(from: number, countIn?: { beats: number; beat: number }) {
    this.stopAll();
    const lead = countIn ? countIn.beats * countIn.beat : 0;
    this.anchor = { time: this.sink.now() + LEAD, pos: from - lead };
    this.clicks = countIn ? Array.from({ length: countIn.beats }, (_, i) => ({ pos: from - lead + i * countIn.beat, strong: i === 0 })) : [];
    this.lap = 0;
    this.next = this.firstFrom(from);
    this.playing = true;
    this.tick();
  }

  private firstFrom(pos: number) {
    const i = this.events.findIndex((e) => e.t >= pos - 1e-6);
    return i < 0 ? this.events.length : i;
  }

  pause() {
    const p = this.position();
    this.stopAll();
    this.playing = false;
    this.anchor = { time: this.sink.now(), pos: Math.max(0, p) };
  }

  setRate(rate: number) {
    if (rate === this.rate) return;
    if (this.playing) {
      const now = this.sink.now();
      const pos = this.raw();
      this.anchor = { time: now, pos };
      // Noch nicht erklungene Töne zurücknehmen und neu planen
      const later = this.handles.filter((h) => h.when > now);
      later.forEach((h) => h.stop());
      this.handles = this.handles.filter((h) => h.when <= now);
      for (let n = later.length - this.requeueClicks(pos); n > 0; n--) {
        if (this.next === 0) {
          this.lap--;
          this.next = this.events.length;
        }
        this.next--;
      }
    }
    this.rate = rate;
    this.tick();
  }

  private planned: { pos: number; strong: boolean }[] = [];
  /** Holt geplante, noch nicht gehörte Vorzähl-Klicks zurück; gibt ihre Zahl zurück. */
  private requeueClicks(pos: number): number {
    const back = this.planned.filter((c) => c.pos > pos);
    this.clicks = [...back, ...this.clicks];
    this.planned = this.planned.filter((c) => c.pos <= pos);
    return back.length;
  }

  private timeOf(pos: number) {
    return this.anchor.time + (pos - this.anchor.pos) / this.rate;
  }

  /** Regelmäßig aufrufen, solange gespielt wird. */
  tick() {
    if (!this.playing) return;
    const now = this.sink.now();
    const until = now + AHEAD;
    this.handles = this.handles.filter((h) => h.when > now - 20);
    while (this.clicks.length && this.timeOf(this.clicks[0].pos) < until) {
      const c = this.clicks.shift()!;
      this.planned.push(c);
      this.handles.push(this.sink.click(Math.max(now, this.timeOf(c.pos)), c.strong));
    }
    while (this.events.length) {
      if (this.next >= this.events.length) {
        if (!this.loop) break;
        this.next = 0;
        this.lap++;
      }
      const e = this.events[this.next];
      const when = this.timeOf(this.lap * this.length + e.t);
      if (when >= until) break;
      this.handles.push(this.sink.note(e.midi, Math.max(now, when), e.dur / this.rate, e.hand));
      this.next++;
    }
    if (!this.loop && this.raw() >= this.length) {
      this.playing = false;
      this.anchor = { time: now, pos: 0 };
      this.onEnd();
    }
  }

  private stopAll() {
    this.handles.forEach((h) => h.stop());
    this.handles = [];
    this.clicks = [];
    this.planned = [];
  }
}
