/** Längere Abstände zwischen zwei Ereignissen gelten als Pause und zählen nur bis hierhin als Übungszeit. */
export const IDLE_LIMIT_MS = 30_000;

/** Summiert die aktive Übungszeit einer Runde. Zeitangaben aus performance.now(). */
export class PracticeClock {
  private total = 0;

  constructor(private last: number) {}

  /** Bei jeder Antwort, jeder neuen Note und am Ende aufrufen; liefert die bisherige Übungszeit in ms. */
  tick(now: number): number {
    this.total += Math.min(IDLE_LIMIT_MS, Math.max(0, now - this.last));
    this.last = now;
    return this.total;
  }
}
