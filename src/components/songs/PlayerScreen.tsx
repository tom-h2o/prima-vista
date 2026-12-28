"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconBack, IconLoop, IconPause, IconPencil, IconPlay, IconToStart } from "@/components/Icons";
import { deleteSong, patchSong } from "@/lib/songs/api";
import { parseScore } from "@/lib/songs/score";
import { parseXml } from "@/lib/songs/xml";
import { clampTempo, MAX_TEMPO, MIN_TEMPO, type Song, type SongSettings } from "@/lib/types";
import { PlayMarker } from "./PlayMarker";
import { ScoreView } from "./ScoreView";
import { SongFields } from "./SongFields";
import { bpmAt, useSongPlayer } from "./useSongPlayer";

type Loop = { from: number; to: number } | null;

export function PlayerScreen({ song }: { song: Song }) {
  const router = useRouter();
  const doc = useMemo(() => parseXml(song.xml), [song.xml]);
  const score = useMemo(() => parseScore(doc), [doc]);
  const [names, setNames] = useState({ title: song.title, composer: song.composer ?? "" });
  const [settings, setSettings] = useState<SongSettings>(song.settings);
  const [loop, setLoop] = useState<Loop>(null);
  /** Schleife wird gerade gewählt: "from" = erster Takt fehlt noch, Zahl = erster Takt steht fest */
  const [choosing, setChoosing] = useState<"from" | number | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const player = useSongPlayer(score, loop, settings);
  const [bar, setBar] = useState(0);

  // Tempo und Hände merken, sobald kurz Ruhe ist
  const saved = useRef(song.settings);
  useEffect(() => {
    if (settings === saved.current) return;
    const timer = setTimeout(() => {
      saved.current = settings;
      patchSong(song.id, { settings }).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [settings, song.id]);

  // Aktueller Takt für die BPM-Anzeige
  const { spot, playing } = player;
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setBar(spot().measure), 250);
    return () => clearInterval(t);
  }, [playing, spot]);

  const onPick = useCallback(
    ({ measure }: { measure: number }) => {
      if (choosing === "from") return setChoosing(measure);
      if (choosing !== null) {
        setLoop({ from: Math.min(choosing, measure), to: Math.max(choosing, measure) });
        return setChoosing(null);
      }
      player.seek(measure);
      setBar(measure);
    },
    [choosing, player],
  );

  const toggleLoop = () => {
    if (loop || choosing !== null) {
      setLoop(null);
      setChoosing(null);
    } else {
      player.pause();
      setChoosing("from");
    }
  };
  const tempo = (v: number) => setSettings((s) => ({ ...s, tempo: clampTempo(v) }));
  const bpm = Math.round((bpmAt(score, bar) * settings.tempo) / 100);
  const marked: Loop = loop ?? (typeof choosing === "number" ? { from: choosing, to: choosing } : null);

  return (
    <main className="song-screen">
      <header className="song-bar">
        <Link href="/songs" className="glass-button glass-button--icon" aria-label="Zurück zu den Songs">
          <IconBack />
        </Link>
        <h1>
          {names.title}
          {names.composer && <span>{names.composer}</span>}
        </h1>
        <button type="button" className="glass-button glass-button--icon" aria-label="Song bearbeiten" onClick={() => { player.pause(); setEditing(true); }}>
          <IconPencil />
        </button>
      </header>

      <div className="glass song-sheet" ref={scroller}>
        <ScoreView doc={doc} score={score} onPick={onPick}>
          {(l) => (
            <>
              {marked &&
                l.measures.map((m, i) =>
                  i >= marked.from && i <= marked.to ? <div key={i} className="bar-mark bar-mark--loop" style={{ left: m.left, top: m.top - 10, width: m.right - m.left, height: m.bottom - m.top + 20 }} /> : null,
                )}
              <PlayMarker layout={l} score={score} spot={player.spot} playing={player.playing} scroller={scroller} />
            </>
          )}
        </ScoreView>
      </div>

      {choosing !== null && (
        <p className="song-hint" role="status">
          {choosing === "from" ? "Tippe den ersten Takt der Schleife an." : `Ab Takt ${score.measures[choosing].number}. Tippe jetzt den letzten Takt an.`}
        </p>
      )}

      <footer className="glass song-controls">
        <button
          type="button"
          className="glass-button glass-button--icon"
          aria-label="Zum Anfang"
          onClick={() => {
            const first = player.timeline.bars[0].measure;
            player.seek(first);
            setBar(first);
          }}
        >
          <IconToStart />
        </button>
        <button type="button" className="glass-button glass-button--primary song-play" aria-label={player.playing ? "Pause" : "Abspielen"} aria-busy={player.loading} onClick={player.toggle}>
          {player.playing ? <IconPause /> : <IconPlay />}
        </button>
        <div className="tempo">
          <button type="button" aria-label="Langsamer" onClick={() => tempo(settings.tempo - 5)}>−</button>
          <input type="range" min={MIN_TEMPO} max={MAX_TEMPO} step={1} value={settings.tempo} aria-label="Tempo in Prozent" onChange={(e) => tempo(Number(e.target.value))} />
          <button type="button" aria-label="Schneller" onClick={() => tempo(settings.tempo + 5)}>+</button>
          <button type="button" className="tempo-value" title="Auf 100 % zurücksetzen" onClick={() => tempo(100)}>
            <strong>{settings.tempo} %</strong>
            <span>{bpm} BPM</span>
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Hände">
          <button type="button" aria-pressed={settings.lh} onClick={() => setSettings((s) => ({ ...s, lh: !s.lh }))}>
            Links
          </button>
          <button type="button" aria-pressed={settings.rh} onClick={() => setSettings((s) => ({ ...s, rh: !s.rh }))}>
            Rechts
          </button>
        </div>
        <button type="button" className="glass-button song-loop" aria-pressed={!!marked || choosing !== null} onClick={toggleLoop}>
          <IconLoop />
          {loop ? `${score.measures[loop.from].number}–${score.measures[loop.to].number}` : "Schleife"}
        </button>
      </footer>

      {editing && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Song bearbeiten">
          <form
            className="glass card song-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await patchSong(song.id, names);
                setEditing(false);
                setError(null);
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <h2>Song bearbeiten</h2>
            <SongFields value={names} onChange={setNames} />
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions">
              <button type="submit" className="glass-button glass-button--primary" disabled={!names.title.trim()}>Speichern</button>
              <Link href={`/songs/${song.id}/pruefen`} className="glass-button">Noten prüfen</Link>
              <button
                type="button"
                className="glass-button song-delete"
                onClick={async () => {
                  if (!confirm(`„${song.title}“ endgültig löschen?`)) return;
                  try {
                    await deleteSong(song.id);
                    router.push("/songs");
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              >
                Löschen
              </button>
              <button type="button" className="glass-button" onClick={() => setEditing(false)}>Schließen</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
