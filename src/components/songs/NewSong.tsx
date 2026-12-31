"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { IconBack } from "@/components/Icons";
import { askAgain, holdUnsaved } from "@/lib/access";
import { createSong, discardOriginal, listSongs, recognize, uploadOriginal } from "@/lib/songs/api";
import { fitImages } from "@/lib/songs/fitImages";
import { crop, MAX_PAGES, openPdf, release, renderPage, toJpeg } from "@/lib/songs/pdf";
import { parseScore } from "@/lib/songs/score";
import { buildFromPages, type PageResult } from "@/lib/songs/transcript";
import { readMusicXml, serialize } from "@/lib/songs/xml";
import type { SongList } from "@/lib/types";
import { SongFields } from "./SongFields";

type Picked = { kind: "xml"; file: File; xml: string } | { kind: "pdf"; file: File; pdf: PDFDocumentProxy; pages: number };
const MAX_BYTES = 30 * 1024 * 1024;
/** Erfahrungswert aus dem Test mit einem vierseitigen Song */
const DOLLARS_PER_PAGE = 0.13;

async function readFile(file: File): Promise<Picked> {
  if (file.size > MAX_BYTES) throw new Error("Die Datei ist größer als 30 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  if (head.includes("%PDF-")) {
    const pdf = await openPdf(bytes.buffer);
    if (pdf.numPages > MAX_PAGES) throw new Error(`Das PDF hat ${pdf.numPages} Seiten. Möglich sind höchstens ${MAX_PAGES}.`);
    return { kind: "pdf", file, pdf, pages: pdf.numPages };
  }
  if (file.type.startsWith("image/")) throw new Error("Fotos kann die App noch nicht lesen, nur PDF und MusicXML.");
  const doc = readMusicXml(bytes);
  parseScore(doc);
  return { kind: "xml", file, xml: serialize(doc) };
}

export function NewSong() {
  const router = useRouter();
  const [names, setNames] = useState({ title: "", composer: "" });
  /** Während des Lesens darf man die Namen noch ändern, es gilt der letzte Stand */
  const latest = useRef(names);
  useEffect(() => {
    latest.current = names;
  }, [names]);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [list, setList] = useState<SongList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [donePages, setDonePages] = useState(0);
  /** Bleibt bei einem Fehler erhalten, damit fertige Seiten nicht noch einmal bezahlt werden */
  const work = useRef<{ key: string | null; pages: Map<number, PageResult>; left: boolean }>({ key: null, pages: new Map(), left: false });

  useEffect(() => {
    listSongs().then(setList, (e: Error) => setError(e.message));
    const w = work.current;
    w.left = false;
    const drop = () => {
      if (w.key) discardOriginal(w.key);
      w.key = null;
    };
    window.addEventListener("pagehide", drop);
    return () => {
      window.removeEventListener("pagehide", drop);
      w.left = true;
      drop();
    };
  }, []);

  // Gelesene Seiten sind bezahlt, eingetippte Namen Arbeit: nicht aus Versehen verlassen
  const started = !!picked || !!names.title.trim();
  useEffect(() => (started ? holdUnsaved() : undefined), [started]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPicked(null);
    setBusy("Datei wird gelesen …");
    if (work.current.key) discardOriginal(work.current.key);
    work.current.key = null;
    work.current.pages.clear();
    setDonePages(0);
    try {
      setPicked(await readFile(file));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };

  const readPages = async (p: Extract<Picked, { kind: "pdf" }>) => {
    const { pages } = work.current;
    const one = async (i: number) => {
      if (pages.has(i)) return;
      // Seite verlassen: keine weiteren Seiten bezahlen
      if (work.current.left) throw new Error("Abgebrochen");
      const img = await renderPage(p.pdf, i);
      const strips = img.boxes.map((b) => crop(img.canvas, b));
      release(img.canvas);
      let data: string[];
      try {
        data = fitImages((quality, scale) => strips.map((c) => toJpeg(c, quality, scale).split(",")[1]));
      } finally {
        strips.forEach(release);
      }
      const images = data.map((d, k) => ({ data: d, staves: img.boxes[k].staves }));
      const first = pages.get(0)?.systeme[0];
      pages.set(i, await recognize(images, { taktart: first?.takte[0]?.taktart ?? null, vorzeichen: first?.vorzeichen ?? null }));
      setDonePages(pages.size);
    };
    // Die erste Seite nennt Takt- und Tonart, danach laufen bis zu drei Seiten gleichzeitig
    await one(0);
    const rest = Array.from({ length: p.pages - 1 }, (_, i) => i + 1);
    const results = await Promise.allSettled(
      [0, 1, 2].map(async () => {
        for (let i = rest.shift(); i !== undefined; i = rest.shift()) await one(i);
      }),
    );
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
    return Array.from({ length: p.pages }, (_, i) => pages.get(i)!);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked || !list) return;
    setError(null);
    try {
      if (picked.kind === "xml") {
        setBusy("Song wird gespeichert …");
        const song = await createSong({ ...names, source: "musicxml", xml: picked.xml });
        router.replace(`/songs/${song.id}`);
        return;
      }
      setBusy("PDF wird hochgeladen …");
      work.current.key ??= await uploadOriginal(picked.file, list.upload);
      if (work.current.left) {
        discardOriginal(work.current.key);
        return;
      }
      setBusy("Noten werden gelesen …");
      const { xml, systems } = buildFromPages(await readPages(picked));
      if (work.current.left) return;
      setBusy("Song wird gespeichert …");
      const song = await createSong({ title: latest.current.title.trim() || names.title, composer: latest.current.composer, source: "pdf", xml, systems, file: { key: work.current.key, name: picked.file.name } });
      work.current.key = null;
      router.replace(`/songs/${song.id}/pruefen`);
    } catch (err) {
      if (work.current.left) return;
      console.error(err);
      setError((err as Error).message);
      setBusy(null);
      askAgain();
    }
  };

  const missing = picked?.kind === "pdf" ? (list?.pdfMissing ?? []) : [];
  const reading = busy === "Noten werden gelesen …" && picked?.kind === "pdf";
  return (
    <main className="page">
      <header className="topbar">
        <Link href="/songs" className="glass-button glass-button--icon" aria-label="Zurück zu den Songs">
          <IconBack />
        </Link>
        <h1>Song hinzufügen</h1>
      </header>
      <form className="glass song-form song-form--page" onSubmit={save}>
        <label className={`file-drop ${picked ? "file-drop--full" : ""}`}>
          <input type="file" aria-label="Notendatei" disabled={!!busy} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
          <strong>{picked ? picked.file.name : "Noten auswählen"}</strong>
          <span>
            {!picked
              ? "PDF oder MusicXML mit Klaviernoten"
              : picked.kind === "pdf"
                ? `${picked.pages} ${picked.pages === 1 ? "Seite" : "Seiten"}, Lesen kostet etwa ${(picked.pages * DOLLARS_PER_PAGE).toFixed(2).replace(".", ",")} $`
                : "MusicXML, wird direkt übernommen"}
          </span>
        </label>
        <SongFields value={names} onChange={setNames} />
        {missing.length > 0 && (
          <p className="error" role="alert">
            PDFs lassen sich noch nicht lesen. In Vercel fehlt: {missing.join(", ")}.
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {busy && (
          <div role="status" className="song-busy">
            <span>{reading ? `Noten werden gelesen: ${donePages} von ${picked.pages} Seiten fertig. Lass die App dabei offen.` : busy}</span>
            {reading && (
              <div className="progress">
                <div style={{ width: `${Math.max(4, (donePages / picked.pages) * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        <button type="submit" className="glass-button glass-button--primary" disabled={!picked || !names.title.trim() || !!busy || !list || missing.length > 0}>
          {error && picked && donePages > 0 ? "Erneut versuchen" : picked?.kind === "pdf" ? "Noten lesen und speichern" : "Speichern"}
        </button>
      </form>
    </main>
  );
}
