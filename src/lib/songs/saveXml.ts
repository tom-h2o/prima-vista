// Speichert korrigierte Noten. Lebt außerhalb der Seite, damit nichts verloren geht, wenn man sie sofort verlässt.
import { patchSong } from "./api";

interface Queue {
  /** Neueste Fassung, die noch nicht beim Server ist */
  next: string | null;
  running: Promise<void> | null;
}
const queues = new Map<number, Queue>();

async function run(id: number, q: Queue): Promise<void> {
  try {
    while (q.next !== null) {
      const now: string = q.next;
      q.next = null;
      try {
        await patchSong(id, { xml: now });
      } catch (e) {
        q.next ??= now;
        throw e;
      }
    }
    queues.delete(id);
  } finally {
    q.running = null;
  }
}

/** Speichert immer den neuesten Stand, nie zwei Anfragen gleichzeitig. */
export function saveXml(id: number, xml: string): Promise<void> {
  const q = queues.get(id) ?? { next: null, running: null };
  queues.set(id, q);
  q.next = xml;
  return flushXml(id);
}

/** Wartet auf laufendes Speichern und versucht Gescheitertes noch einmal. */
export async function flushXml(id: number): Promise<void> {
  const q = queues.get(id);
  if (q) await (q.running ??= run(id, q));
}

/** Verwirft, was noch nicht gespeichert ist. */
export const dropXml = (id: number) => void queues.delete(id);
