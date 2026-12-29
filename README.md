# Prima Vista

Persönliche Web-App zum Training des Notenlesens am Klavier – Schwerpunkt Bassschlüssel, dazu Violinschlüssel mit Hilfslinien. Läuft auf dem iPhone als Web-App vom Home-Bildschirm und auf dem MacBook im Browser.

## Funktionen (Version 1)

- Einzelne Noten im Bass- und Violinschlüssel, mit und ohne Hilfslinien
- Antwort über die Bildschirm-Tastatur oder ein echtes Keyboard (MIDI); es zählt die exakte Taste inklusive Oktave
- Ton beim Tippen (Klavier-Samples), Stummschalter in der Übung und in den Einstellungen
- Zwei Modi: **20 Noten** (Trefferquote und Antwortzeit) und **60 Sekunden** (richtige Noten, Rekord pro Level)
- 10 Level, die sich nacheinander öffnen: Eine 20-Noten-Runde mit mindestens 90 % schaltet das nächste frei
- Adaptives Üben: fehleranfällige und langsame Noten kommen häufiger, falsche Noten kehren nach drei Zügen zurück, bis sie sitzen, keine Note zweimal direkt hintereinander
- Statistik: Trefferquote und Antwortzeit gesamt und pro Schlüssel, Verlauf der letzten 30 Tage, schwächste Noten, Rekorde
- Tagesziel (Standard 5 Minuten) und Serie; ein geändertes Ziel gilt ab heute, frühere Tage behalten ihres. Pausen zählen höchstens 30 Sekunden als Übungszeit
- Ohne Verbindung merkt sich das Gerät Runden und geänderte Einstellungen und überträgt sie später; jede Runde zählt nur einmal
- Anmeldung mit Passkey über die Pforte (`login.040labs.de`), Fortschritt in Postgres (Neon) – auf allen Geräten gleich
- **Songs:** Klaviernoten als PDF oder MusicXML hochladen und in einstellbarem Tempo (25–150 %) abspielen lassen
- Hell- und Dunkelmodus (folgt dem System oder von Hand), Startanimation mit Bassschlüssel

## Level

| Level | Schlüssel | Inhalt | Tonumfang |
| --- | --- | --- | --- |
| 1 | Violin | Noten im System | e' bis f'' |
| 2 | Bass | Noten auf den Linien | G, H, d, f, a |
| 3 | Bass | Noten in den Zwischenräumen | A, c, e, g |
| 4 | Bass | komplettes System | G bis a |
| 5 | beide | Systeme gemischt | wie Level 1 und 4 |
| 6 | Bass | Hilfslinien oberhalb | h bis e' |
| 7 | Bass | Hilfslinien unterhalb | C bis F |
| 8 | Violin | Hilfslinien unterhalb | a bis d' |
| 9 | Violin | Hilfslinien oberhalb | g'' bis c''' |
| 10 | beide | alles gemischt | C bis c''' |

Die Tastatur zeigt jeweils den Ausschnitt vom c unterhalb des tiefsten bis zum h oberhalb des höchsten Tons des Levels. Ein kleiner Punkt markiert c'.

## Songs

- **Hochladen:** PDF oder MusicXML (`.musicxml`, `.xml`, `.mxl`) mit Klaviernoten auf zwei Systemen. Den Titel vergibt der Nutzer. MusicXML liest die App selbst. PDFs zerlegt sie in Notenzeilen und lässt sie seitenweise von der Claude-API lesen (Kosten je Seite, höchstens 20 Seiten).
- **Prüfen:** Original und erkannte Noten nebeneinander. Takte, deren Notenwerte nicht aufgehen, und schlecht lesbare Zeilen sind markiert. Tonhöhe und Länge einzelner Noten lassen sich ändern, Noten löschen.
- **Abspielen:** Marke läuft mit, Zeilen wechseln von selbst, Wiederholungen und Sprünge wie notiert, Hände einzeln stumm, Schleife, ein Takt Vorzählen, Start bei jedem angetippten Takt. Tempo und Hände merkt sich die App je Song.
- **Exportieren:** neu gesetztes PDF (A4) mit allen Korrekturen, MusicXML zum Weiterbearbeiten und das hochgeladene Original. Handy und Tablet öffnen das Teilen-Menü, sonst startet ein Download.
- **Speicher:** Noten als MusicXML in der Datenbank, das Original-PDF privat in Vercel Blob. MusicXML-Dateien werden nicht zusätzlich als Original abgelegt.
- **Mitspielen** (mit Keyboard über MIDI): Die App wartet, bis die richtigen Tasten gedrückt sind, und bewertet keinen Rhythmus. Nach zwei falschen Tönen oder fünf Sekunden zeigt sie die Notennamen. Mit einer Hand begleitet sie auf Wunsch die andere. Am Ende stehen die Takte, die gehakt haben; ein Tipp macht sie zur Schleife. Gespeichert werden letztes und bestes Ergebnis ganzer Durchgänge je Hand, die Zeit zählt zum Tagesziel.

Nicht enthalten: Handyfotos, MIDI-Dateien, Liedtext, durchlaufendes Metronom.

## Lokal starten

```bash
npm install
```

```bash
npm run dev
```

Für die Anmeldung vorher eine `.env.local` mit dem Testnutzer anlegen (siehe `.env.example`) und die App unter `http://localhost:3000` öffnen, nicht unter `127.0.0.1`. Der Testnutzer speichert in einer eingebetteten Postgres-Datenbank (PGlite) unter `.data/pglite`.

## Auf Vercel veröffentlichen

1. Repository in Vercel importieren (Framework: Next.js, keine weiteren Einstellungen nötig).
2. In Vercel unter *Storage* eine Neon-Datenbank verbinden oder bei Neon ein Projekt anlegen und die Verbindungszeichenfolge kopieren.
3. Umgebungsvariablen setzen:
   - `DATABASE_URL` – Neon-Verbindungszeichenfolge
   - nur für Vorschauen (*Preview*): `PFORTE_TEST_USER` und `TEST_DATABASE_URL`, siehe unten
   - für Songs aus PDF: `ANTHROPIC_API_KEY` und `ANTHROPIC_MODEL` (Modell-ID aus der Anthropic-Dokumentation)
4. Für Songs aus PDF unter *Storage* einen **privaten** Blob-Speicher anlegen und mit dem Projekt verbinden.
5. Deployen. Die Tabellen legt die App beim ersten Aufruf selbst an.

## Anmeldung

Die App läuft unter `prima-vista.040labs.de` und nutzt das Paket `pforte-auth`. In der Pforte ist sie mit dem Kürzel `prima-vista` eingetragen. In Produktion braucht das keine Variablen.

- **Nur Admins:** Alle Konten teilen sich denselben Fortschritt, deshalb verlangt der Server die Rolle `admin`.
- **Jede Schnittstelle prüft selbst** (`guarded` in `src/lib/server/access.ts`). Die Seiten enthalten keine Daten. `tests/unit/access.test.ts` geht alle Schnittstellen durch, eine neue muss dort eingetragen werden.
- **Im Browser** startet die App immer. Ist der Zugang abgelaufen, erneuert sie ihn still. Ist die Sitzung zu Ende oder die Pforte gestört, bleiben Übungen und Eingaben auf dem Gerät (`src/lib/access.ts`, `src/lib/pforte.ts`).
- **Vorschauen** melden einen Testnutzer an. Er arbeitet nur mit `TEST_DATABASE_URL`. Fehlt sie oder zeigt sie auf die echte Datenbank, lässt die App niemanden hinein. Der Dateispeicher ist gemeinsam, der Testnutzer löscht dort nichts.
- **Alte Adresse** (`prima-vista-rho.vercel.app`): zeigt nur noch den Umzug an.

## Auf dem iPhone installieren

Seite in Safari öffnen, anmelden, *Teilen → Zum Home-Bildschirm*. Die App startet dann ohne Browserleiste mit eigenem Symbol.

**Querformat:** Eine Web-App kann die Ausrichtung auf dem iPhone nicht sperren – Safari ignoriert `orientation` im Manifest, und die Screen-Orientation-Sperre ist dort nicht verfügbar. Die Übung zeigt deshalb im Hochformat einen Hinweis, das Gerät zu drehen. Startseite, Statistik und Einstellungen funktionieren in beiden Ausrichtungen.

**Ton:** Audio startet auf dem iPhone erst nach der ersten Berührung. Ab iOS 17 spielt die App auch bei aktivem Stummschalter des Geräts (`navigator.audioSession`).

## Tests

```bash
npm test
```

```bash
npm run e2e
```

`npm test` prüft Notennamen, Positionen, Level, adaptive Auswahl, Serie, die Datenbanklogik und das Lesen, Abspielen und Ändern von Songs. `npm run e2e` baut die App und spielt mit Playwright komplette Abläufe durch (Login, Runden, Freischalten, Zeitmodus, Statistik, Einstellungen, Hochformat-Hinweis, Manifest, Verbindungsabbrüche, Keyboard, Songs, Mitspielen, Export). Die Claude-API und die Pforte ersetzen dabei kleine Testserver.

## Aufbau

- `src/lib/notes.ts`, `levels.ts` – Noten (MIDI, deutsche Namen mit H), Level, Tastaturausschnitt
- `src/lib/adaptive.ts` – gewichtete Auswahl, Wiederholung falscher Noten
- `src/lib/input.ts`, `midi.ts` – Eingabequellen: Bildschirm-Tastatur und Keyboard über Web MIDI (Chrome/Edge am Computer, Einstellung pro Gerät)
- `src/lib/practiceClock.ts` – Übungszeit ohne lange Pausen
- `src/lib/roundQueue.ts` – Warteschlange für noch nicht übertragene Runden
- `src/lib/audio.ts` – Web Audio mit Klavier-Samples
- `src/lib/songs/` – MusicXML lesen und ändern, Abspielplan, Player, Mitspielen (`practice.ts`), Notenzeilen im PDF finden, Erkennung in MusicXML umsetzen, Export (`export.ts`, `engrave.ts`)
- `src/lib/server/` – Datenbank (Neon oder PGlite) und Abfragen
- `src/lib/server/access.ts`, `src/lib/access.ts`, `src/lib/pforte.ts` – Zugang über die Pforte
- `src/components/songs/` – Song-Liste, Hochladen, Player, Mitspielen, Prüfansicht
- `src/components/` – Notensystem (SVG), Tastatur, Übung, Startanimation

## Nachweise

- Notenschlüssel und Notenköpfe: Bravura © Steinberg Media Technologies, SIL Open Font License 1.1 (als SVG-Pfade in `src/lib/glyphs.ts`, erzeugt mit `scripts/extract-glyphs.mjs`)
- Klavier-Samples: Salamander Grand Piano (Alexander Holm, CC BY 3.0) über das npm-Paket `tonejs-instrument-piano-mp3`, gekürzt auf 2,6 s
- Notenbild der Songs: OpenSheetMusicDisplay (BSD-3-Clause); PDF-Anzeige: PDF.js (Apache 2.0); PDF-Export: jsPDF und svg2pdf.js (MIT) mit der Schrift Liberation Sans (GPL v2 mit Ausnahme für eingebettete Schriften)
