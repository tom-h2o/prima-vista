"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getSong } from "@/lib/songs/api";
import { flushXml } from "@/lib/songs/saveXml";
import type { Song } from "@/lib/types";

/** Lädt den Song aus der Adresse und reicht ihn weiter. */
export function SongLoader({ children }: { children: (song: Song) => React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const [song, setSong] = useState<Song | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    // Eine eben gemachte Korrektur kann noch unterwegs sein
    flushXml(Number(id))
      .catch((e: Error) => {
        throw new Error(`Deine letzte Korrektur ist noch nicht gespeichert. ${e.message}`);
      })
      .then(() => getSong(id))
      .then(
        (s) => !gone && setSong(s),
        (e: Error) => !gone && setError(e.message),
      );
    return () => {
      gone = true;
    };
  }, [id]);
  if (song) return children(song);
  return (
    <main className="page">
      <p className="empty" role="status">
        {error ?? "Song wird geladen …"}
      </p>
      {error && (
        <p className="empty">
          <Link href="/songs" className="glass-button">
            Zu den Songs
          </Link>
        </p>
      )}
    </main>
  );
}
