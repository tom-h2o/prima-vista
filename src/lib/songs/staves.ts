// Findet die Notensysteme auf einer Seite (Graustufenbild), damit jedes einzeln und groß erkannt werden kann.

export interface GrayImage {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}
export interface SystemBox {
  top: number;
  bottom: number;
  /** Anzahl Notenzeilen: 2 = Klavier, 3 = mit Gesang */
  staves: number;
}

const STRIPS = 24;

interface Staff {
  top: number;
  bottom: number;
  gap: number;
}

/** Grenze zwischen Tinte und Papier: etwas unter dem Papierton */
function inkLevel({ data }: GrayImage): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 7) hist[data[i]]++;
  let paper = 255;
  for (let v = 128, best = 0; v < 256; v++) if (hist[v] > best) [best, paper] = [hist[v], v];
  return paper * 0.78;
}

export function findSystems(img: GrayImage): SystemBox[] {
  const { data, width: w, height: h } = img;
  const ink = inkLevel(img);
  // Tinte je Zeile in senkrechten Streifen: so lässt sich eine schiefe Seite schnell gerade rechnen
  const x0 = Math.floor(w * 0.08);
  const x1 = Math.ceil(w * 0.92);
  const sw = (x1 - x0) / STRIPS;
  const strips = Array.from({ length: STRIPS }, (_, s) => {
    const a = Math.floor(x0 + s * sw);
    const b = Math.floor(x0 + (s + 1) * sw);
    const col = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      let c = 0;
      for (let x = a; x < b; x++) if (data[y * w + x] < ink) c++;
      col[y] = c / (b - a);
    }
    return col;
  });
  const profile = (slope: number) => {
    const out = new Float32Array(h);
    strips.forEach((col, s) => {
      const off = Math.round(slope * (x0 + (s + 0.5) * sw - w / 2));
      for (let y = Math.max(0, -off); y < Math.min(h, h - off); y++) out[y] += col[y + off] / STRIPS;
    });
    return out;
  };
  let best = { score: -1, slope: 0, rows: new Float32Array(h) };
  for (let k = -20; k <= 20; k++) {
    const slope = k * 0.0015;
    const rows = profile(slope);
    let score = 0;
    for (const v of rows) if (v > 0.4) score += v * v;
    if (score > best.score * 1.0001) best = { score, slope, rows };
  }
  const { rows, slope } = best;

  const lines: number[] = [];
  for (let y = 0; y < h; y++) {
    if (rows[y] <= 0.45) continue;
    let e = y;
    while (e + 1 < h && rows[e + 1] > 0.45) e++;
    lines.push((y + e) / 2);
    y = e + 1;
  }
  const staves: Staff[] = [];
  for (let i = 0; i + 5 <= lines.length; ) {
    const five = lines.slice(i, i + 5);
    const gap = (five[4] - five[0]) / 4;
    const even = five.every((y, k) => !k || Math.abs(y - five[k - 1] - gap) <= Math.max(1.5, gap * 0.12));
    if (even && gap >= 5 && gap <= 60) {
      staves.push({ top: five[0], bottom: five[4], gap });
      i += 5;
    } else i++;
  }
  if (!staves.length) return [];

  // Zeilen gehören zusammen, wenn links ein Strich den Zwischenraum durchzieht
  const linked = (a: Staff, b: Staff) => {
    const from = Math.ceil(a.bottom + 2);
    const to = Math.floor(b.top - 2);
    for (let x = Math.floor(w * 0.01); x < w * 0.3; x++) {
      let hit = 0;
      for (let y = from; y < to; y++) {
        const yy = y + Math.round(slope * (x - w / 2));
        if (yy >= 0 && yy < h && (data[yy * w + x] < ink || data[yy * w + x + 1] < ink)) hit++;
      }
      if (hit >= (to - from) * 0.95) return true;
    }
    return false;
  };
  const joins = staves.slice(1).map((s, i) => linked(staves[i], s));
  const pairs = !joins.some(Boolean) && staves.length % 2 === 0;
  const groups: Staff[][] = [];
  staves.forEach((s, i) => {
    if (i && (pairs ? i % 2 === 1 : joins[i - 1])) groups.at(-1)!.push(s);
    else groups.push([s]);
  });

  const drift = Math.abs(slope) * (w / 2);
  return groups.map((g, i) => {
    const gap = g[0].gap;
    const prev = groups[i - 1]?.at(-1);
    const next = groups[i + 1]?.[0];
    // Platz für Akkorde, Hilfslinien und Zeichen, ohne in das Nachbarsystem zu ragen
    const above = Math.max(g[0].top - (i ? 8 : 13) * gap, prev ? prev.bottom + gap : 0);
    const below = Math.min(g.at(-1)!.bottom + 6 * gap, next ? next.top - gap : h);
    return { top: Math.max(0, Math.floor(above - drift)), bottom: Math.min(h, Math.ceil(below + drift)), staves: g.length };
  });
}
