"use client";

import { useState } from "react";
import { deliver, NeedsTap } from "@/lib/download";
import { getOriginal } from "@/lib/songs/api";
import { exportXml, fileName, type Names } from "@/lib/songs/export";

type Kind = "pdf" | "xml" | "original";
interface Props {
  songId: number;
  doc: Document;
  names: Names;
  hasFile: boolean;
  onClose: () => void;
}

const FORMATS: { kind: Kind; name: string; hint: string }[] = [
  { kind: "pdf", name: "PDF", hint: "Zum Drucken, mit deinen Korrekturen" },
  { kind: "xml", name: "MusicXML", hint: "Zum Bearbeiten, zum Beispiel in MuseScore" },
  { kind: "original", name: "Original-PDF", hint: "Die Datei, die du hochgeladen hast" },
];

export function ExportDialog({ songId, doc, names, hasFile, onClose }: Props) {
  const [busy, setBusy] = useState<Kind | null>(null);
  /** Fertig, wartet aber auf einen zweiten Tipp für das Teilen-Menü */
  const [ready, setReady] = useState<{ kind: Kind; file: File } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async (kind: Kind): Promise<File> => {
    if (kind === "xml") return new File([exportXml(doc, names)], fileName(names.title, "musicxml"), { type: "application/vnd.recordare.musicxml+xml" });
    if (kind === "original") return new File([await getOriginal(songId)], fileName(`${names.title} (Original)`, "pdf"), { type: "application/pdf" });
    try {
      const { scorePdf } = await import("@/lib/songs/engrave");
      return new File([await scorePdf(doc, names)], fileName(names.title, "pdf"), { type: "application/pdf" });
    } catch (e) {
      console.error(e);
      throw new Error("Das PDF konnte nicht erstellt werden. Prüfe die Verbindung und versuche es noch einmal.");
    }
  };
  const run = async (kind: Kind) => {
    setBusy(kind);
    setError(null);
    let file: File | null = ready?.kind === kind ? ready.file : null;
    setReady(null);
    try {
      file ??= await create(kind);
      await deliver(file);
    } catch (e) {
      if (e instanceof NeedsTap && file) setReady({ kind, file });
      else setError((e as Error).message);
    }
    setBusy(null);
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Noten exportieren">
      <div className="glass card">
        <h2>Noten exportieren</h2>
        <ul className="export-list">
          {FORMATS.filter((f) => f.kind !== "original" || hasFile).map(({ kind, name, hint }) => (
            <li key={kind} className="setting">
              <div className="setting-text">
                {name}
                <span>{hint}</span>
              </div>
              <button type="button" className={`glass-button${ready?.kind === kind ? " glass-button--primary" : ""}`} aria-label={`${name} ${ready?.kind === kind ? "sichern" : "exportieren"}`} disabled={busy !== null} onClick={() => run(kind)}>
                {busy === kind ? "Moment …" : ready?.kind === kind ? "Sichern" : "Exportieren"}
              </button>
            </li>
          ))}
        </ul>
        {ready && <p role="status">Die Datei ist fertig. Tippe auf „Sichern“.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="glass-button" onClick={onClose}>Schließen</button>
        </div>
      </div>
    </div>
  );
}
