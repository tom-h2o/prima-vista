import type { RoundInput } from "./types";

// Warteschlange für noch nicht bestätigte Runden (localStorage). Jede Runde steht hier, bis der
// Server sie angenommen oder endgültig abgelehnt hat. Es wird immer frisch gelesen und gezielt
// per Kennung entfernt, damit gleichzeitig hinzugefügte Runden erhalten bleiben.

const QUEUE_KEY = "pv-pending-rounds";

export type QueuedRound = RoundInput & { id: string };

export function newRoundId(): string {
  // randomUUID fehlt ohne HTTPS (z. B. beim Testen über die lokale IP-Adresse)
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function write(queue: QueuedRound[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

export function readQueue(): QueuedRound[] {
  let raw: RoundInput[] = [];
  try {
    raw = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as RoundInput[];
  } catch {}
  if (raw.every((r) => r.id)) return raw as QueuedRound[];
  // Runden aus älteren App-Versionen haben noch keine Kennung
  const queue = raw.map((r) => ({ ...r, id: r.id ?? newRoundId() }));
  write(queue);
  return queue;
}

export function enqueue(round: QueuedRound) {
  write([...readQueue(), round]);
}

export function dequeue(id: string) {
  write(readQueue().filter((r) => r.id !== id));
}
