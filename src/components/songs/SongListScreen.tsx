"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { IconBack, IconPlus, IconSong } from "@/components/Icons";
import { listSongs } from "@/lib/songs/api";
import type { SongInfo } from "@/lib/types";

const HANDS = [["rh", "Rechts"], ["lh", "Links"], ["both", "Beide"]] as const;
/** Bestwerte vom Mitspielen, z. B. „Rechts 92 % · Beide 61 %“ */
const bestOf = (s: SongInfo) => HANDS.flatMap(([hand, name]) => (s.results[hand] ? [`${name} ${s.results[hand].best} %`] : [])).join(" · ");

export function SongListScreen() {
  const [songs, setSongs] = useState<SongInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setError(null);
    listSongs().then((l) => setSongs(l.songs), (e: Error) => setError(e.message));
  };
  useEffect(load, []);
  return (
    <main className="page">
      <header className="topbar">
        <Link href="/" className="glass-button glass-button--icon" aria-label="Zurück">
          <IconBack />
        </Link>
        <h1>Songs</h1>
        <Link href="/songs/neu" className="glass-button glass-button--primary">
          <IconPlus />
          Song hinzufügen
        </Link>
      </header>
      {error ? (
        <div className="empty" role="alert">
          <p>{error}</p>
          <button type="button" className="glass-button" onClick={load}>Erneut versuchen</button>
        </div>
      ) : !songs ? (
        <p className="empty" role="status">Songs werden geladen …</p>
      ) : !songs.length ? (
        <p className="empty">Noch keine Songs. Lade Klaviernoten als PDF oder MusicXML hoch, dann spielt die App sie dir vor.</p>
      ) : (
        <ul className="song-list">
          {songs.map((s) => (
            <li key={s.id}>
              <Link href={`/songs/${s.id}`} className="glass song-card">
                <IconSong />
                <span className="song-title">
                  <strong>{s.title}</strong>
                  {s.composer && <span>{s.composer}</span>}
                </span>
                {bestOf(s) && <span className="song-best">{bestOf(s)}</span>}
                {s.settings.tempo !== 100 && <span className="song-tempo">{s.settings.tempo} %</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
