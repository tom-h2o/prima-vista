"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconBack, IconPause, IconPlay, IconTrash, IconUndo } from "@/components/Icons";
import { piano } from "@/lib/audio";
import { askAgain, holdUnsaved } from "@/lib/access";
import { dropXml, flushXml, saveXml } from "@/lib/songs/saveXml";
import { deleteNote, markChecked, setDuration, toneName, transposeNote } from "@/lib/songs/edit";
import { parseScore, suspiciousMeasures, TPQ } from "@/lib/songs/score";
import { noteType } from "@/lib/songs/values";
import { parseXml, serialize } from "@/lib/songs/xml";
import type { Song } from "@/lib/types";
import { OriginalStrip } from "./OriginalStrip";
import { PlayMarker } from "./PlayMarker";
import { ScoreView } from "./ScoreView";
import { useSongPlayer } from "./useSongPlayer";

const LENGTHS: [string, string, number][] = [
  ["Ganze", "1", 4],
  ["Halbe", "½", 2],
  ["Viertel", "¼", 1],
  ["Achtel", "⅛", 0.5],
  ["Sechzehntel", "1/16", 0.25],
];

interface Selection {
  measure: number;
  note: number | null;
}

export function ReviewScreen({ song }: { song: Song }) {
  const router = useRouter();
  const back = `/songs/${song.id}`;
  const [xml, setXml] = useState(song.xml);
  const [selected, setSelected] = useState<Selection>({ measure: 0, note: null });
  /** Frühere Fassungen samt Auswahl: Die Nummern der Noten gelten nur für ihre eigene Fassung */
  const [undo, setUndo] = useState<{ xml: string; selected: Selection }[]>([]);
  const [status, setStatus] = useState<"" | "saving" | "error">("");
  const doc = useMemo(() => parseXml(xml), [xml]);
  const score = useMemo(() => parseScore(doc), [doc]);
  const flagged = useMemo(() => suspiciousMeasures(score), [score]);
  const scroller = useRef<HTMLDivElement>(null);
  // Geprüft wird das ganze Stück, auch wenn beim Üben eine Hand ausgeschaltet war
  const player = useSongPlayer(score, null, { tempo: song.settings.tempo, rh: true, lh: true });

  const store = useCallback(async (saving: Promise<void>) => {
    setStatus("saving");
    try {
      await saving;
      setStatus("");
      return true;
    } catch {
      setStatus("error");
      askAgain();
      return false;
    }
  }, []);

  useEffect(() => (status ? holdUnsaved() : undefined), [status]);

  const change = (value: string) => {
    setXml(value);
    void store(saveXml(song.id, value));
  };
  const [leaving, setLeaving] = useState(false);
  /** „Fertig“ und Zurück warten, bis die letzte Korrektur gespeichert ist. */
  const leave = async (e: { preventDefault: () => void }) => {
    if (!status) return;
    e.preventDefault();
    if (leaving) return;
    setLeaving(true);
    if (await store(flushXml(song.id))) return router.push(back);
    setLeaving(false);
    if (!confirm("Die letzte Änderung konnte nicht gespeichert werden. Seite trotzdem verlassen? Die Änderung geht dann verloren.")) return;
    dropXml(song.id);
    router.push(back);
  };
  const edit = (fn: (d: Document) => void) => {
    const copy = parseXml(xml);
    fn(copy);
    const next = serialize(copy);
    try {
      parseScore(copy);
    } catch {
      return; // die letzte Note darf nicht verschwinden
    }
    setUndo((u) => [...u.slice(-49), { xml, selected }]);
    change(next);
  };

  const takeBack = () => {
    const last = undo.at(-1)!;
    change(last.xml);
    setSelected(last.selected);
    setUndo((u) => u.slice(0, -1));
  };

  const { seek } = player;
  const select = useCallback(
    (hit: { measure: number; note: number | null }) => {
      setSelected(hit);
      seek(hit.measure);
      const n = hit.note === null ? null : score.notes.find((x) => x.index === hit.note);
      if (n?.midi) {
        piano.unlock();
        void piano.preload().then(() => piano.note(n.midi!, piano.now() + 0.02, 0.6, n.hand));
      }
    },
    [seek, score],
  );

  const note = selected.note === null ? null : (score.notes.find((n) => n.index === selected.note) ?? null);
  const shape = note && noteType(note.duration);
  const system = song.systems.find((s) => selected.measure >= s.from && selected.measure <= s.to);
  const blurry = song.systems.filter((s) => !s.legible);
  const incomplete = [...new Set(song.systems.filter((s) => s.incomplete).map((s) => s.page + 1))];
  const [hintSeen, setHintSeen] = useState(false);
  const [gapSeen, setGapSeen] = useState(false);
  const nextFlag = flagged.find((i) => i > selected.measure) ?? flagged[0];
  const transpose = (by: number) => {
    edit((d) => transposeNote(d, note!.index, by));
    if (note!.midi) piano.note(note!.midi + by, piano.now() + 0.02, 0.6, note!.hand);
  };
  const setLength = (q: number, dots: number) => edit((d) => setDuration(d, note!.index, q * TPQ * (dots ? 1.5 : 1)));

  return (
    <main className="song-screen">
      <header className="song-bar">
        <Link href={back} onNavigate={leave} className="glass-button glass-button--icon" aria-label="Zum Song">
          <IconBack />
        </Link>
        <h1>
          Noten prüfen
          <span>{song.title}</span>
        </h1>
        {flagged.length > 0 ? (
          <button
            type="button"
            className="glass-button review-flag"
            onClick={() => {
              player.pause();
              setSelected({ measure: nextFlag, note: null });
              seek(nextFlag);
            }}
          >
            {flagged.length} {flagged.length === 1 ? "Takt" : "Takte"} ansehen
          </button>
        ) : incomplete.length > 0 ? (
          <span className="review-ok review-ok--open">Es können Takte fehlen</span>
        ) : (
          <span className="review-ok">Alle Takte gehen auf</span>
        )}
        <button type="button" className="glass-button glass-button--icon" aria-label="Rückgängig" disabled={!undo.length} onClick={takeBack}>
          <IconUndo />
        </button>
        <button type="button" className="glass-button glass-button--icon" aria-label={player.playing ? "Pause" : "Anhören"} onClick={player.toggle}>
          {player.playing ? <IconPause /> : <IconPlay />}
        </button>
        <Link href={back} onNavigate={leave} aria-disabled={leaving} className="glass-button glass-button--primary">{leaving ? "Speichert …" : "Fertig"}</Link>
      </header>

      {status === "error" && (
        <div className="notice" role="alert">
          Die letzte Änderung ist noch nicht gespeichert.{" "}
          <button type="button" className="link-button" onClick={() => void store(flushXml(song.id))}>Erneut versuchen</button>
        </div>
      )}
      {incomplete.length > 0 && !gapSeen && (
        <div className="notice">
          {incomplete.length === 1 ? `Seite ${incomplete[0]} wurde` : `Die Seiten ${incomplete.join(", ")} wurden`} vielleicht nicht vollständig gelesen. Vergleiche mit dem Original. Fehlen Takte, lies das PDF noch einmal ein.{" "}
          <button type="button" className="link-button" onClick={() => setGapSeen(true)}>Verstanden</button>
        </div>
      )}
      {blurry.length > 0 && !hintSeen && (
        <div className="notice">
          Schlecht lesbar im Original: {blurry.map((s) => `Takt ${s.from + 1}–${s.to + 1}`).join(", ")}. Dort können falsche Noten stehen.{" "}
          <button type="button" className="link-button" onClick={() => setHintSeen(true)}>Verstanden</button>
        </div>
      )}

      <div className="review-panes">
        {song.hasFile && system && <OriginalStrip songId={song.id} page={system.page} system={system.incomplete ? null : system.system} at={(selected.measure - system.from) / (system.to - system.from + 1)} />}
        <div className="glass song-sheet" ref={scroller}>
          <ScoreView doc={doc} score={score} onPick={select}>
            {(l) => {
              const m = l.measures[selected.measure];
              const at = l.notes.find((n) => n.index === selected.note);
              return (
                <>
                  {flagged.map((i) => {
                    const f = l.measures[i];
                    return f && <div key={i} className="bar-mark bar-mark--flag" style={{ left: f.left, top: f.top - 10, width: f.right - f.left, height: f.bottom - f.top + 20 }} />;
                  })}
                  {m && <div className="bar-mark bar-mark--selected" style={{ left: m.left, top: m.top - 10, width: m.right - m.left, height: m.bottom - m.top + 20 }} />}
                  {at && <div className="note-mark" style={{ left: at.x, top: at.y }} />}
                  <PlayMarker layout={l} score={score} spot={player.spot} playing={player.playing} scroller={scroller} />
                </>
              );
            }}
          </ScoreView>
        </div>
      </div>

      <footer className="glass song-controls review-controls">
        <span className="review-info">
          <strong>Takt {score.measures[selected.measure]?.number}</strong>
          <span>
            {note
              ? note.midi === null
                ? "Pause"
                : toneName(doc, note.index)
              : flagged.includes(selected.measure)
                ? "Die Notenwerte gehen nicht auf"
                : "Note antippen zum Ändern"}
          </span>
        </span>
        {note && (
          <>
            {note.midi !== null && (
              <div className="segmented" role="group" aria-label="Tonhöhe">
                <button type="button" onClick={() => transpose(-1)}>Tiefer</button>
                <button type="button" onClick={() => transpose(1)}>Höher</button>
              </div>
            )}
            <div className="segmented" role="group" aria-label="Länge">
              {LENGTHS.map(([name, label, q]) => (
                <button key={name} type="button" aria-label={name} aria-pressed={!!shape && shape.type === noteType(q * TPQ)!.type} onClick={() => setLength(q, 0)}>
                  {label}
                </button>
              ))}
              <button
                type="button"
                aria-label="Punktiert"
                aria-pressed={!!shape?.dots}
                disabled={!shape}
                onClick={() => setLength(shape!.dots ? note.duration / TPQ / 1.5 : note.duration / TPQ, shape!.dots ? 0 : 1)}
              >
                •
              </button>
            </div>
            <button
              type="button"
              className="glass-button glass-button--icon"
              aria-label={note.midi === null ? "Pause löschen" : "Note löschen"}
              onClick={() => {
                edit((d) => deleteNote(d, note.index));
                setSelected({ measure: selected.measure, note: null });
              }}
            >
              <IconTrash />
            </button>
          </>
        )}
        {!note && flagged.includes(selected.measure) && (
          <button type="button" className="glass-button" onClick={() => edit((d) => markChecked(d, selected.measure))}>
            Takt stimmt so
          </button>
        )}
      </footer>
    </main>
  );
}
