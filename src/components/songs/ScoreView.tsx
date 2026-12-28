"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { displayXml } from "@/lib/songs/chords";
import { pick, readLayout, type ScoreLayout } from "@/lib/songs/layout";
import type { Score } from "@/lib/songs/score";

interface Props {
  doc: Document;
  /** Aus doc gelesen; ändert sich mit jeder Korrektur */
  score: Score;
  onPick: (hit: { measure: number; note: number | null }) => void;
  onLayout?: (l: ScoreLayout) => void;
  children?: (l: ScoreLayout) => React.ReactNode;
}

/** Zeichnet die Noten in ganzen Zeilen und meldet, wo was steht. */
export function ScoreView({ doc, score, onPick, onLayout, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const osmd = useRef<OpenSheetMusicDisplay | null>(null);
  const [layout, setLayout] = useState<ScoreLayout | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ score, onLayout });
  latest.current = { score, onLayout };
  const drawnFor = useRef<Score | null>(null);

  const draw = useCallback(() => {
    const o = osmd.current;
    if (!o || !paper.current || !drawnFor.current) return;
    const ink = getComputedStyle(paper.current).color;
    const width = paper.current.clientWidth;
    if (!width) return;
    o.setOptions({ defaultColorMusic: ink, defaultColorNotehead: ink, defaultColorStem: ink, defaultColorRest: ink, defaultColorLabel: ink });
    o.Zoom = width < 1000 ? 0.7 : 0.95;
    o.render();
    const l = readLayout(o, drawnFor.current);
    setLayout(l);
    latest.current.onLayout?.(l);
  }, []);

  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        if (!osmd.current) {
          const lib = await import("opensheetmusicdisplay");
          if (gone || !paper.current) return;
          osmd.current = new lib.OpenSheetMusicDisplay(paper.current, {
            backend: "svg",
            autoResize: false,
            disableCursor: true,
            drawingParameters: "compact",
            drawTitle: false,
            drawSubtitle: false,
            drawComposer: false,
            drawLyricist: false,
            drawCredits: false,
            drawPartNames: false,
            drawPartAbbreviations: false,
            drawLyrics: false,
            drawMeasureNumbers: true,
            autoGenerateMultipleRestMeasuresFromRestMeasures: false,
            newSystemFromXML: false,
            newPageFromXML: false,
          });
          const rules = osmd.current.EngravingRules;
          rules.PageLeftMargin = rules.PageRightMargin = 2;
          rules.MinimumDistanceBetweenSystems = 2;
        }
        const o = osmd.current;
        const hasBeams = doc.getElementsByTagName("beam").length > 0;
        o.setOptions({ autoBeam: !hasBeams });
        await o.load(displayXml(doc));
        if (gone) return;
        drawnFor.current = score;
        draw();
        setFailed(false);
      } catch (e) {
        if (gone) return;
        console.error(e);
        setFailed(true);
      }
    })();
    return () => {
      gone = true;
    };
  }, [doc, score, draw]);

  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    let width = el.clientWidth;
    let timer: ReturnType<typeof setTimeout>;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(draw, 150);
    };
    const size = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        later();
      }
    });
    size.observe(el);
    // Hell/Dunkel gewechselt: Noten in der neuen Farbe zeichnen
    const theme = new MutationObserver(later);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const media = matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", later);
    return () => {
      clearTimeout(timer);
      size.disconnect();
      theme.disconnect();
      media.removeEventListener("change", later);
    };
  }, [draw]);

  useEffect(
    () => () => {
      osmd.current?.destroy();
      osmd.current = null;
      drawnFor.current = null;
    },
    [],
  );

  const click = (e: React.MouseEvent) => {
    if (!layout || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const hit = pick(layout, e.clientX - r.left, e.clientY - r.top);
    if (hit) onPick(hit);
  };

  return (
    <div className="score" ref={box} onClick={click} data-ready={layout ? "" : undefined} data-measures={layout?.measures.length}>
      <div className="score-paper" ref={paper} />
      {layout && <div className="score-overlay">{children?.(layout)}</div>}
      {!layout && !failed && <p className="empty">Noten werden gezeichnet …</p>}
      {failed && <p className="empty">Diese Noten lassen sich nicht anzeigen.</p>}
    </div>
  );
}
