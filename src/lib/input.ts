// Eingabequellen sind austauschbar: Die Übung hört nur auf den InputBus.
// Es melden sich an: die Bildschirm-Tastatur (Keyboard.tsx) und ein echtes Keyboard über MIDI (midi.ts).

export type InputSource = "screen" | "midi";

export interface NoteInput {
  midi: number;
  source: InputSource;
  at: number; // performance.now()
}

type Listener = (input: NoteInput) => void;

class InputBus {
  private listeners = new Set<Listener>();

  emit(midi: number, source: InputSource): void {
    const input = { midi, source, at: performance.now() };
    for (const l of this.listeners) l(input);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const inputBus = new InputBus();
