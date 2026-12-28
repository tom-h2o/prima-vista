/** Zeitraster: Ticks pro Viertel */
export const TPQ = 960;

export const TYPES: [string, number][] = [["whole", 4], ["half", 2], ["quarter", 1], ["eighth", 0.5], ["16th", 0.25], ["32nd", 0.125]];

/** Notenwert zu einer Länge, null wenn sie sich nicht mit einer einzelnen Note schreiben lässt. */
export function noteType(ticks: number): { type: string; dots: number } | null {
  for (const [type, q] of TYPES) {
    if (ticks === q * TPQ) return { type, dots: 0 };
    if (ticks === q * TPQ * 1.5) return { type, dots: 1 };
  }
  return null;
}
