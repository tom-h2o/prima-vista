"use client";

import Link from "next/link";
import { useMidi } from "@/components/useMidi";
import { noteName } from "@/lib/notes";
import { xAt, type ScoreLayout } from "@/lib/songs/layout";
import type { Score } from "@/lib/songs/score";
import type { SongSpot } from "@/lib/types";
import { LAPS_TO_MASTER, type PlayAlongView } from "./usePlayAlong";

export const spotName = (score: Score, { from, to }: SongSpot) =>
  from === to ? `Takt ${score.measures[from].number}` : `Takt ${score.measures[from].number}–${score.measures[to].number}`;

/** Fällige und getroffene Notenköpfe, falsche Taste und Hilfe */
export function PracticeMarks({ layout, score, view }: { layout: ScoreLayout; score: Score; view: PlayAlongView }) {
  const { step } = view;
  const m = step && layout.measures[step.measure];
  if (!m) return null;
  const x = xAt(m, step.tick, score.measures[step.measure].length);
  // Am rechten Rand steht das Schild links vom Strich
  const edge = layout.measures.reduce((r, b) => Math.max(r, b?.right ?? 0), 0);
  const side = x > edge - 130 ? { right: `calc(100% - ${x}px)` } : { left: x };
  return (
    <>
      {step.notes.map(({ index, midi }) => {
        const n = layout.notes.find((b) => b.index === index);
        return n && <div key={index} className={`due-note ${view.hits.includes(midi) ? "due-note--hit" : ""}`} data-testid="faellig" data-midi={midi} style={{ left: n.x, top: n.y }} />;
      })}
      {view.help && (
        <div className="note-tag" data-testid="hilfe" style={{ ...side, top: Math.max(2, m.top - 44) }}>
          {step.wanted.map(noteName).join("  ")}
        </div>
      )}
      {view.wrong !== null && (
        <div className="note-tag note-tag--wrong" data-testid="falsch" style={{ ...side, top: m.bottom + 16 }}>
          {noteName(view.wrong)}
        </div>
      )}
    </>
  );
}

/** Zeile unter den Noten: was gerade zu tun ist */
export function PracticeStrip({ view, score, looping, spots, onSpot, onWhole }: { view: PlayAlongView; score: Score; looping: boolean; spots: SongSpot[]; onSpot: (s: SongSpot) => void; onWhole: () => void }) {
  const { status } = useMidi();
  if (status !== "connected") {
    return (
      <div className="practice-strip" role="status">
        {status === "unsupported" ? (
          "Mitspielen geht am Computer in Chrome oder Edge, mit einem Keyboard am MIDI-Anschluss."
        ) : status === "waiting" ? (
          "Kein Keyboard gefunden. Schalte es ein und prüfe das Kabel."
        ) : (
          <>
            Zum Mitspielen brauchst du dein Keyboard. <Link href="/einstellungen">Jetzt verbinden</Link>
          </>
        )}
      </div>
    );
  }
  const { laps } = view;
  if (view.empty) return <div className="practice-strip" role="status">Hier hat die gewählte Hand nichts zu spielen.</div>;
  if (view.active && looping && laps.done > 0) {
    const mastered = laps.streak >= LAPS_TO_MASTER;
    return (
      <div className="practice-strip" role="status" data-testid="durchgang">
        {mastered
          ? `Die Stelle sitzt: ${laps.streak}-mal ohne Fehler.`
          : laps.streak > 0
            ? `Durchgang ${laps.done}: ohne Fehler (${laps.streak} von ${LAPS_TO_MASTER})`
            : `Durchgang ${laps.done}: ${laps.errors === 0 ? "mit Hilfe" : laps.errors === 1 ? "1 falscher Ton" : `${laps.errors} falsche Töne`}`}
        {mastered && (
          <button type="button" className="glass-button" onClick={onWhole}>
            Ganzes Stück spielen
          </button>
        )}
      </div>
    );
  }
  if (view.active) return <div className="practice-strip" role="status">Spiel die markierten Noten. Die App wartet auf dich.</div>;
  return (
    <div className="practice-strip">
      {spots.length > 0 && !looping ? (
        <>
          Zuletzt gehakt:
          <SpotButtons score={score} spots={spots} onSpot={onSpot} />
        </>
      ) : (
        "Drück auf Start. Vorher kannst du einen Takt antippen, ab dem du spielen willst."
      )}
    </div>
  );
}

function SpotButtons({ score, spots, onSpot }: { score: Score; spots: SongSpot[]; onSpot: (s: SongSpot) => void }) {
  return (
    <span className="spots">
      {spots.map((s) => (
        <button key={s.from} type="button" className="glass-button" onClick={() => onSpot(s)}>
          {spotName(score, s)}
        </button>
      ))}
    </span>
  );
}

export function PracticeResult({ result, best, score, onSpot, onAgain, onClose }: { result: NonNullable<PlayAlongView["result"]>; best: number | null; score: Score; onSpot: (s: SongSpot) => void; onAgain: () => void; onClose: () => void }) {
  const { summary, whole } = result;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Auswertung">
      <div className="glass card" data-testid="auswertung">
        <h2>{whole ? "Durchgespielt" : "Bis hierhin"}</h2>
        <div className="big-number">{summary.percent} %</div>
        <p>
          {summary.clean} von {summary.total} Griffen auf Anhieb richtig
        </p>
        {whole && best !== null && (
          <div className={`note-banner ${summary.percent > best ? "note-banner--good" : "note-banner--hint"}`}>
            {summary.percent > best ? `Neuer Bestwert! Bisher: ${best} %` : `Bestwert: ${best} %`}
          </div>
        )}
        {summary.spots.length > 0 ? (
          <>
            <p style={{ marginTop: 14 }}>Hier hat es gehakt. Tippe auf eine Stelle, um sie zu üben:</p>
            <SpotButtons score={score} spots={summary.spots} onSpot={onSpot} />
          </>
        ) : (
          <p style={{ marginTop: 14 }}>Kein Takt hat gehakt.</p>
        )}
        <div className="actions">
          <button type="button" className="glass-button" onClick={onClose}>
            Schließen
          </button>
          <button type="button" className="glass-button glass-button--primary" onClick={onAgain} autoFocus>
            Nochmal
          </button>
        </div>
      </div>
    </div>
  );
}
