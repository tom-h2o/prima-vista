"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { IconBack, IconExport, IconLoop, IconPause, IconPencil, IconPlay, IconStop, IconToStart } from "@/components/Icons";
import { useMidi } from "@/components/useMidi";
import { KEY_RANGES } from "@/lib/midi";
import { deleteSong, patchSong } from "@/lib/songs/api";
import { parseScore } from "@/lib/songs/score";
import { parseXml } from "@/lib/songs/xml";
import { clampTempo, MAX_TEMPO, MIN_TEMPO, type Song, type SongSettings, type SongSpot } from "@/lib/types";
import { ExportDialog } from "./ExportDialog";
import { PracticeMarks, PracticeResult, PracticeStrip } from "./PlayAlongParts";
import { PlayMarker } from "./PlayMarker";
import { ScoreView } from "./ScoreView";
import { SongFields } from "./SongFields";
import { usePlayAlong } from "./usePlayAlong";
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
  const [dialog, setDialog] = useState<"edit" | "export" | null>(null);
  const open = (d: typeof dialog) => {
    player.pause();
    practice.quit();
    setDialog(d);
  };
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"listen" | "play">("listen");
  const playAlong = mode === "play";
  // Beim Mitspielen bedeuten die Hände, was man selbst spielt; die App darf dann beide erklingen lassen
  const player = useSongPlayer(score, loop, playAlong ? { ...settings, rh: true, lh: true } : settings);
  const [bar, setBar] = useState(0);

  const { submitSongRun } = useApp();
  const midi = useMidi();
  const hands = settings.rh && settings.lh ? "both" : settings.rh ? "rh" : "lh";
  const [results, setResults] = useState(song.results);
  /** Bestwert vor dem gerade beendeten Durchgang */
  const [before, setBefore] = useState<number | null>(null);
  const practice = usePlayAlong({
    timeline: player.timeline,
    looping: !!loop,
    rh: settings.rh,
    lh: settings.lh,
    keys: KEY_RANGES[midi.keys],
    accompany: settings.accompany,
    tempo: settings.tempo,
    onRun: ({ durationMs, summary }) => {
      submitSongRun({ songId: song.id, durationMs, hands, percent: summary?.percent ?? null, spots: summary?.spots ?? [] });
      if (!summary) return;
      const best = results[hands]?.best ?? null;
      setBefore(best);
      setResults({ ...results, [hands]: { last: summary.percent, best: Math.max(best ?? 0, summary.percent), spots: summary.spots } });
    },
  });
  const { view } = practice;
  const spots = (results[hands]?.spots ?? []).filter((s) => s.to < score.measures.length);

  const switchMode = (next: typeof mode) => {
    if (next === mode) return;
    player.pause();
    practice.quit();
    setMode(next);
    if (next === "play" && !settings.rh && !settings.lh) setSettings((s) => ({ ...s, rh: true, lh: true }));
  };
  const startAt = (measure: number) => practice.start(Math.max(0, player.timeline.bars.findIndex((b) => b.measure === measure)));
  const toggleHand = (hand: "rh" | "lh") =>
    setSettings((s) => {
      const next = { ...s, [hand]: !s[hand] };
      // Beim Mitspielen muss eine Hand übrig bleiben: dann ist es die andere
      return playAlong && !next.rh && !next.lh ? { ...next, rh: hand === "lh", lh: hand === "rh" } : next;
    });
  const practiseSpot = (s: SongSpot) => {
    practice.startAfterChange();
    setChoosing(null);
    setLoop({ ...s });
  };
  const wholeSong = () => {
    practice.startAfterChange();
    setLoop(null);
  };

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
      const within = player.timeline.bars.findIndex((b) => b.measure === measure);
      if (within < 0) return;
      player.seek(measure);
      setBar(measure);
      if (view.active) practice.start(within);
    },
    [choosing, player, practice, view.active],
  );

  const toggleLoop = () => {
    if (loop || choosing !== null) {
      setLoop(null);
      setChoosing(null);
    } else {
      player.pause();
      practice.quit();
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
        <div className="segmented song-mode" role="group" aria-label="Modus">
          <button type="button" aria-pressed={!playAlong} onClick={() => switchMode("listen")}>
            Anhören
          </button>
          <button type="button" aria-pressed={playAlong} onClick={() => switchMode("play")}>
            Mitspielen
          </button>
        </div>
        <button type="button" className="glass-button glass-button--icon" aria-label="Noten exportieren" onClick={() => open("export")}>
          <IconExport />
        </button>
        <button type="button" className="glass-button glass-button--icon" aria-label="Song bearbeiten" onClick={() => open("edit")}>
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
              <PlayMarker layout={l} score={score} spot={view.active ? practice.spot : player.spot} playing={player.playing || view.active} scroller={scroller} />
              {view.active && <PracticeMarks layout={l} score={score} view={view} />}
            </>
          )}
        </ScoreView>
      </div>

      {choosing !== null && (
        <p className="song-hint" role="status">
          {choosing === "from" ? "Tippe den ersten Takt der Schleife an." : `Ab Takt ${score.measures[choosing].number}. Tippe jetzt den letzten Takt an.`}
        </p>
      )}

      {playAlong && choosing === null && <PracticeStrip view={view} score={score} looping={!!loop} spots={spots} onSpot={practiseSpot} onWhole={wholeSong} />}

      <footer className="glass song-controls">
        <button
          type="button"
          className="glass-button glass-button--icon"
          aria-label="Zum Anfang"
          onClick={() => {
            const first = player.timeline.bars[0].measure;
            player.seek(first);
            setBar(first);
            if (view.active) practice.start(0);
          }}
        >
          <IconToStart />
        </button>
        {playAlong ? (
          <button
            type="button"
            className="glass-button glass-button--primary song-play song-play--start"
            disabled={!view.active && midi.status !== "connected"}
            onClick={() => {
              if (!view.active) return startAt(player.spot().measure);
              // Beim nächsten Start geht es hier weiter
              player.seek(practice.spot().measure);
              practice.stop();
            }}
          >
            {view.active ? <IconStop /> : <IconPlay />}
            {view.active ? "Stopp" : "Start"}
          </button>
        ) : (
          <button type="button" className="glass-button glass-button--primary song-play" aria-label={player.playing ? "Pause" : "Abspielen"} aria-busy={player.loading} onClick={player.toggle}>
            {player.playing ? <IconPause /> : <IconPlay />}
          </button>
        )}
        <div className="tempo">
          <button type="button" aria-label="Langsamer" onClick={() => tempo(settings.tempo - 5)}>−</button>
          <input type="range" min={MIN_TEMPO} max={MAX_TEMPO} step={1} value={settings.tempo} aria-label="Tempo in Prozent" onChange={(e) => tempo(Number(e.target.value))} />
          <button type="button" aria-label="Schneller" onClick={() => tempo(settings.tempo + 5)}>+</button>
          <button type="button" className="tempo-value" title="Auf 100 % zurücksetzen" onClick={() => tempo(100)}>
            <strong>{settings.tempo} %</strong>
            <span>{bpm} BPM</span>
          </button>
        </div>
        <div className="segmented" role="group" aria-label={playAlong ? "Hände, die du spielst" : "Hände"}>
          <button type="button" aria-pressed={settings.lh} onClick={() => toggleHand("lh")}>
            Links
          </button>
          <button type="button" aria-pressed={settings.rh} onClick={() => toggleHand("rh")}>
            Rechts
          </button>
        </div>
        {playAlong && hands !== "both" && (
          <button type="button" className="glass-button song-loop" title="Die App spielt die andere Hand" aria-pressed={settings.accompany} onClick={() => setSettings((s) => ({ ...s, accompany: !s.accompany }))}>
            Begleitung
          </button>
        )}
        <button type="button" className="glass-button song-loop" aria-pressed={!!marked || choosing !== null} onClick={toggleLoop}>
          <IconLoop />
          {loop ? `${score.measures[loop.from].number}–${score.measures[loop.to].number}` : "Schleife"}
        </button>
      </footer>

      {view.result && (
        <PracticeResult
          result={view.result}
          best={before}
          score={score}
          onSpot={practiseSpot}
          onAgain={() => practice.start(0)}
          onClose={() => {
            if (view.result?.whole) player.seek(player.timeline.bars[0].measure);
            practice.quit();
          }}
        />
      )}

      {dialog === "export" && <ExportDialog songId={song.id} doc={doc} names={names} hasFile={song.hasFile} onClose={() => setDialog(null)} />}

      {dialog === "edit" && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Song bearbeiten">
          <form
            className="glass card song-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await patchSong(song.id, names);
                setDialog(null);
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
              <button type="button" className="glass-button" onClick={() => setDialog(null)}>Schließen</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
