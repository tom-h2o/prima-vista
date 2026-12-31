"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteSong, patchSong } from "@/lib/songs/api";
import { SongFields } from "./SongFields";

interface Names {
  title: string;
  composer: string;
}

/** Arbeitet mit einer Kopie der Namen; erst nach dem Speichern gelten sie auch im Song. */
export function EditDialog({ songId, names, onSaved, onClose }: { songId: number; names: Names; onSaved: (n: Names) => void; onClose: () => void }) {
  const router = useRouter();
  const [draft, setDraft] = useState(names);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Song bearbeiten">
      <form
        className="glass card song-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const next = { title: draft.title.trim(), composer: draft.composer.trim() };
          try {
            await patchSong(songId, next);
            onSaved(next);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <h2>Song bearbeiten</h2>
        <SongFields value={draft} onChange={setDraft} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="submit" className="glass-button glass-button--primary" disabled={!draft.title.trim()}>Speichern</button>
          <Link href={`/songs/${songId}/pruefen`} className="glass-button">Noten prüfen</Link>
          <button
            type="button"
            className="glass-button song-delete"
            onClick={async () => {
              if (!confirm(`„${names.title}“ endgültig löschen?`)) return;
              try {
                await deleteSong(songId);
                router.push("/songs");
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            Löschen
          </button>
          <button type="button" className="glass-button" onClick={onClose}>Schließen</button>
        </div>
      </form>
    </div>
  );
}
