/** Vercel nimmt höchstens 4,5 MB je Anfrage an. Etwas Luft bleibt für den Rest der Anfrage. */
export const MAX_IMAGE_CHARS = 4_000_000;

const STEPS: [quality: number, scale: number][] = [[0.85, 1], [0.7, 1], [0.55, 1], [0.55, 0.75], [0.5, 0.5]];

/** Verkleinert die Bilder einer Seite nur so weit, bis sie zusammen in eine Anfrage passen (verrauschte Scans). */
export function fitImages(encode: (quality: number, scale: number) => string[]): string[] {
  for (const [quality, scale] of STEPS) {
    const out = encode(quality, scale);
    if (out.reduce((sum, s) => sum + s.length, 0) <= MAX_IMAGE_CHARS) return out;
  }
  throw new Error("Diese Seite ist zu groß zum Lesen. Scanne sie bitte mit weniger Auflösung oder in Schwarz-Weiß.");
}
