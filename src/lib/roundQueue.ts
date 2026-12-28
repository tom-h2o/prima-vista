import type { RoundInput, SongRunInput } from "./types";

// Warteschlangen für noch nicht bestätigte Runden und Song-Läufe (localStorage). Jeder Eintrag steht hier,
// bis der Server ihn angenommen oder endgültig abgelehnt hat. Es wird immer frisch gelesen und gezielt
// per Kennung entfernt, damit gleichzeitig hinzugefügte Einträge erhalten bleiben.

export type QueuedRound = RoundInput & { id: string };

export function newRoundId(): string {
  // randomUUID fehlt ohne HTTPS (z. B. beim Testen über die lokale IP-Adresse)
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function makeQueue<T extends { id: string }>(key: string) {
  const write = (queue: T[]) => {
    try {
      localStorage.setItem(key, JSON.stringify(queue));
    } catch {}
  };
  const read = (): T[] => {
    let raw: T[] = [];
    try {
      raw = JSON.parse(localStorage.getItem(key) ?? "[]") as T[];
    } catch {}
    if (raw.every((r) => r.id)) return raw;
    // Runden aus älteren App-Versionen haben noch keine Kennung
    const queue = raw.map((r) => ({ ...r, id: r.id ?? newRoundId() }));
    write(queue);
    return queue;
  };
  return {
    read,
    add: (entry: T) => write([...read(), entry]),
    remove: (id: string) => write(read().filter((r) => r.id !== id)),
  };
}

export const { read: readQueue, add: enqueue, remove: dequeue } = makeQueue<QueuedRound>("pv-pending-rounds");
export const songRunQueue = makeQueue<SongRunInput>("pv-pending-song-runs");
