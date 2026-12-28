"use client";

import { useEffect, useRef } from "react";
import { xAt, type ScoreLayout } from "@/lib/songs/layout";
import type { Score } from "@/lib/songs/score";
import type { Spot } from "./useSongPlayer";

/** Strich, der mitläuft und die Anzeige von Zeile zu Zeile mitnimmt. */
export function PlayMarker({ layout, score, spot, playing, scroller }: { layout: ScoreLayout; score: Score; spot: () => Spot; playing: boolean; scroller: React.RefObject<HTMLElement | null> }) {
  const line = useRef<HTMLDivElement>(null);
  const count = useRef<HTMLSpanElement>(null);
  const system = useRef(-1);

  useEffect(() => {
    system.current = -1;
  }, [layout, playing]);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const el = line.current;
      const s = spot();
      const m = layout.measures[s.measure];
      if (!el || !m) return;
      const x = xAt(m, s.tick, score.measures[s.measure].length);
      el.style.transform = `translate(${x}px, ${m.top - 14}px)`;
      el.style.height = `${m.bottom - m.top + 28}px`;
      el.dataset.measure = String(s.measure + 1);
      const text = s.count === null ? "" : String(s.count);
      if (count.current && count.current.textContent !== text) count.current.textContent = text;
      if (system.current !== m.system) {
        const box = scroller.current;
        const first = system.current < 0;
        system.current = m.system;
        const sys = layout.systems[m.system];
        // Zeile nach oben holen, damit die nächste schon zu sehen ist
        if (box) {
          const end = box.scrollTop + box.clientHeight;
          const visible = first && !playing ? sys.top < end - 60 && sys.bottom > box.scrollTop + 60 : sys.top >= box.scrollTop && sys.bottom <= end;
          const calm = first || matchMedia("(prefers-reduced-motion: reduce)").matches;
          if (playing || !visible) box.scrollTo({ top: Math.max(0, sys.top - 8), behavior: calm ? "auto" : "smooth" });
        }
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [layout, score, spot, playing, scroller]);

  return (
    <div className={`play-marker ${playing ? "play-marker--on" : ""}`} ref={line} data-testid="marke">
      <span className="count-in" ref={count} aria-live="off" />
    </div>
  );
}
