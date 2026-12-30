// PDF-Seiten im Browser zeichnen und in Notensysteme zerlegen.
import type { PDFDocumentProxy } from "pdfjs-dist";
import { findSystems, type SystemBox } from "./staves";

export const MAX_PAGES = 20;
const WIDTH = 2500;
const MAX_HEIGHT = 3600;

export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  try {
    return await pdfjs.getDocument({ data, wasmUrl: "/pdfjs/wasm/", standardFontDataUrl: "/pdfjs/standard_fonts/" }).promise;
  } catch (e) {
    console.error(e);
    throw new Error((e as Error)?.name === "PasswordException" ? "Das PDF ist mit einem Passwort geschützt." : "Das PDF lässt sich nicht öffnen.");
  }
}

export interface PageImage {
  canvas: HTMLCanvasElement;
  /** Ganze Seite mit staves 0, wenn keine Notensysteme zu finden waren */
  boxes: SystemBox[];
}

/** index ab 0 */
export async function renderPage(doc: PDFDocumentProxy, index: number): Promise<PageImage> {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(WIDTH / base.width, MAX_HEIGHT / base.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  await page.render({ canvas, canvasContext: ctx, viewport, background: "#fff" }).promise;
  page.cleanup();
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const gray = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  const boxes = findSystems({ data: gray, width: canvas.width, height: canvas.height });
  return { canvas, boxes: boxes.length ? boxes : [{ top: 0, bottom: canvas.height, staves: 0 }] };
}

export function crop(canvas: HTMLCanvasElement, box: SystemBox): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = box.bottom - box.top;
  out.getContext("2d")!.drawImage(canvas, 0, -box.top);
  return out;
}

export function toJpeg(canvas: HTMLCanvasElement, quality = 0.85, scale = 1): string {
  if (scale === 1) return canvas.toDataURL("image/jpeg", quality);
  const small = document.createElement("canvas");
  small.width = Math.round(canvas.width * scale);
  small.height = Math.round(canvas.height * scale);
  small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
  const url = small.toDataURL("image/jpeg", quality);
  release(small);
  return url;
}

/** Gibt den Speicher sofort frei, Safari hält ihn sonst lange fest. */
export const release = (canvas: HTMLCanvasElement) => {
  canvas.width = canvas.height = 0;
};
