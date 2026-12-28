import type { Clef } from "./notes";
import type { SystemRange } from "./songs/transcript";

export type Mode = "count" | "timed";
export type Theme = "system" | "light" | "dark";

export interface Settings {
  showNoteNames: boolean;
  sound: boolean;
  dailyGoalMinutes: number;
  theme: Theme;
}

export const DEFAULT_SETTINGS: Settings = {
  showNoteNames: false,
  sound: true,
  dailyGoalMinutes: 5,
  theme: "system",
};

export interface NoteStat {
  clef: Clef;
  midi: number;
  attempts: number;
  correct: number;
  totalTimeMs: number;
  /** gleitender Mittelwert der Fehler (0..1), jüngere Antworten zählen mehr */
  errorAvg: number;
  /** gleitender Mittelwert der Antwortzeit in ms */
  timeAvg: number;
}

export interface Answer {
  clef: Clef;
  midi: number;
  pressed: number;
  correct: boolean;
  timeMs: number;
}

export interface RoundInput {
  /** Eindeutige Kennung vom Gerät: Mehrfach gesendete Runden zählen nur einmal */
  id?: string;
  mode: Mode;
  level: number;
  durationMs: number;
  completed: boolean;
  localDate: string; // YYYY-MM-DD in der Zeitzone des Geräts
  answers: Answer[];
}

export interface RoundResult {
  unlockedNext: boolean;
  newRecord: boolean;
  previousRecord: number | null;
}

export interface AppState {
  settings: Settings;
  unlockedLevel: number;
  /** Rekorde im Zeitmodus pro Level */
  records: Record<string, number>;
  noteStats: NoteStat[];
  todayMs: number;
  streak: number;
}

export interface StatsSummary {
  total: { attempts: number; correct: number; avgMs: number | null };
  byClef: Record<Clef, { attempts: number; correct: number; avgMs: number | null }>;
  history: { date: string; attempts: number; correct: number; avgMs: number; practiceMs: number }[];
  weakest: NoteStat[];
  records: Record<string, number>;
  rounds: number;
  streak: number;
  bestStreak: number;
}

/* ---------- Songs ---------- */

export interface SongSettings {
  /** Tempo in Prozent des Originals */
  tempo: number;
  rh: boolean;
  lh: boolean;
}
export const DEFAULT_SONG_SETTINGS: SongSettings = { tempo: 100, rh: true, lh: true };
export const MIN_TEMPO = 25;
export const MAX_TEMPO = 150;
export const clampTempo = (v: number) => Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(v)));

export interface SongInfo {
  id: number;
  title: string;
  composer: string | null;
  source: "musicxml" | "pdf";
  createdAt: string;
  settings: SongSettings;
}
export interface Song extends SongInfo {
  /** Noten als MusicXML */
  xml: string;
  /** Bei PDFs: welche Takte wo im Original stehen */
  systems: SystemRange[];
  hasFile: boolean;
}
export interface SongList {
  songs: SongInfo[];
  /** Was für die PDF-Erkennung noch eingerichtet werden muss */
  pdfMissing: string[];
  upload: "blob" | "local" | "missing";
}
