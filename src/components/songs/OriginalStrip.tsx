"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { appFetch } from "@/lib/access";
import { crop, openPdf, release, renderPage, toJpeg } from "@/lib/songs/pdf";

/** Zeigt die Zeile des Original-PDFs, in der der gewählte Takt steht. at = ungefähre Stelle in der Zeile (0 bis 1) */
export function OriginalStrip({ songId, page, system, at }: { songId: number; page: number; system: number; at: number }) {
  const pdf = useRef<Promise<PDFDocumentProxy> | null>(null);
  const pages = useRef(new Map<number, Promise<string[]>>());
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      pdf.current ??= appFetch(`/api/songs/${songId}/file`).then(async (r) => {
        if (!r.ok) throw new Error("Original fehlt");
        return openPdf(await r.arrayBuffer());
      });
      const doc = await pdf.current;
      if (!pages.current.has(page))
        pages.current.set(
          page,
          renderPage(doc, page).then(({ canvas, boxes }) => {
            const out = boxes.map((b) => {
              const c = crop(canvas, b);
              const url = toJpeg(c);
              release(c);
              return url;
            });
            release(canvas);
            return out;
          }),
        );
      const strips = await pages.current.get(page)!;
      if (!gone) setSrc(strips[Math.min(system, strips.length - 1)]);
    };
    load().catch((e) => {
      console.error(e);
      if (!gone) setError(true);
    });
    return () => {
      gone = true;
    };
  }, [songId, page, system]);

  // Ist die Zeile breiter als der Platz, zum gewählten Takt schieben
  const box = useRef<HTMLDivElement>(null);
  const align = () => {
    const el = box.current;
    if (el) el.scrollLeft = at * el.scrollWidth - el.clientWidth * 0.1;
  };
  useEffect(align, [at, src]);

  return (
    <div className="original" ref={box}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} onLoad={align} alt={`Original, Seite ${page + 1}, Zeile ${system + 1}`} /> : <p className="empty">{error ? "Das Original lässt sich nicht anzeigen." : "Original wird geladen …"}</p>}
    </div>
  );
}
