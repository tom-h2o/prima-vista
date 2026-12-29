// Echtes Keyboard über Web MIDI. Läuft in Chrome und Edge am Computer, nicht in Safari und nicht auf dem iPhone.
// Die Einstellung gehört zum Gerät (localStorage), weil das Keyboard nur an einem davon hängt.

import { piano } from "./audio";
import { inputBus } from "./input";

export type MidiStatus =
  | "off"
  | "unsupported"
  | "connecting" // wartet auf die Erlaubnis im Browser
  | "connected"
  | "waiting" // erlaubt, aber kein Keyboard angeschlossen
  | "denied"
  | "failed";

/** Übliche Keyboards: tiefste und höchste Taste */
export const KEY_RANGES = {
  49: { low: 36, high: 84 },
  61: { low: 36, high: 96 },
  76: { low: 28, high: 103 },
  88: { low: 21, high: 108 },
} as const;
export type KeyCount = keyof typeof KEY_RANGES;
export const KEY_COUNTS = Object.keys(KEY_RANGES).map(Number) as KeyCount[];

export interface MidiState {
  status: MidiStatus;
  /** Namen der angeschlossenen Geräte */
  devices: string[];
  /** Spielt die App den Ton zusätzlich zum Keyboard? */
  sound: boolean;
  /** Zuletzt gespielte Taste, zum Prüfen der Verbindung */
  last: number | null;
  keys: KeyCount;
}

export const MIDI_OFF: MidiState = { status: "off", devices: [], sound: false, last: null, keys: 61 };

const KEY = "pv-midi";
const DRUM_CHANNEL = 9;

export class MidiKeyboard {
  private state = MIDI_OFF;
  private enabled = false;
  private access: MIDIAccess | null = null;
  private attempt = 0;
  private listeners = new Set<() => void>();

  constructor(private play: (midi: number) => void) {}

  getState = (): MidiState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<MidiState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ on: this.enabled, sound: this.state.sound, keys: this.state.keys }));
    } catch {}
  }

  /** Beim Start der App: verbindet nur, wenn das Keyboard auf diesem Gerät eingeschaltet war. */
  async restore(): Promise<void> {
    let saved: { on?: boolean; sound?: boolean; keys?: KeyCount } = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {}
    this.set({ sound: saved.sound === true, keys: KEY_COUNTS.find((k) => k === saved.keys) ?? MIDI_OFF.keys });
    if (!("requestMIDIAccess" in navigator)) this.set({ status: "unsupported" });
    else if (saved.on) await this.connect();
  }

  async connect(): Promise<void> {
    if (!("requestMIDIAccess" in navigator)) return this.set({ status: "unsupported" });
    const attempt = ++this.attempt;
    this.release();
    this.enabled = true;
    this.save();
    this.set({ status: "connecting" });
    try {
      const access = await navigator.requestMIDIAccess();
      if (attempt !== this.attempt) return; // inzwischen getrennt oder neu verbunden
      this.access = access;
      access.onstatechange = this.update;
      this.update();
    } catch (e) {
      if (attempt !== this.attempt) return;
      const name = e instanceof DOMException ? e.name : "";
      this.set({ status: name === "NotAllowedError" || name === "SecurityError" ? "denied" : "failed" });
    }
  }

  disconnect(): void {
    this.attempt++;
    this.release();
    this.enabled = false;
    this.save();
    this.set({ status: "off" });
  }

  setSound(sound: boolean): void {
    this.set({ sound });
    this.save();
  }

  setKeys(keys: KeyCount): void {
    this.set({ keys });
    this.save();
  }

  private release() {
    if (this.access) {
      this.access.onstatechange = null;
      this.access.inputs.forEach((input) => (input.onmidimessage = null));
      this.access = null;
    }
    this.set({ devices: [], last: null });
  }

  /** Läuft auch beim Ein- und Ausstecken */
  private update = () => {
    const devices: string[] = [];
    this.access?.inputs.forEach((input) => {
      if (input.state !== "connected") return;
      if (input.onmidimessage !== this.onMessage) input.onmidimessage = this.onMessage;
      devices.push(input.name || "Keyboard");
    });
    const status = devices.length > 0 ? "connected" : "waiting";
    if (status === this.state.status && devices.join("\n") === this.state.devices.join("\n")) return;
    this.set({ status, devices });
  };

  private onMessage = (e: MIDIMessageEvent) => {
    const [head, midi, velocity] = e.data ?? [];
    // Nur gedrückte Tasten; Lautstärke 0 bedeutet Loslassen, das Begleit-Schlagzeug zählt nicht
    if ((head & 0xf0) !== 0x90 || !velocity || (head & 0x0f) === DRUM_CHANNEL) return;
    if (this.state.sound) this.play(midi);
    this.set({ last: midi });
    inputBus.emit(midi, "midi");
  };
}

export const midiKeyboard = new MidiKeyboard((midi) => piano.play(midi));
