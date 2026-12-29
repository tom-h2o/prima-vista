"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { appFetch } from "@/lib/access";
import { localDateString } from "@/lib/dates";
import { piano } from "@/lib/audio";
import { midiKeyboard } from "@/lib/midi";
import { keepFresh } from "@/lib/pforte";
import { dequeue, enqueue, newRoundId, readQueue, songRunQueue, type QueuedRound } from "@/lib/roundQueue";
import { DEFAULT_SETTINGS, type AppState, type RoundInput, type RoundResult, type Settings, type SongRunInput } from "@/lib/types";

/** saved = beim Server, queued = wird später gesendet, rejected = vom Server endgültig abgelehnt */
export type SubmitOutcome = { status: "saved"; result: RoundResult } | { status: "queued" } | { status: "rejected" };

interface Ctx {
  state: AppState | null;
  settings: Settings;
  /** Der Fortschritt konnte zuletzt nicht geladen werden; `state` ist dann null oder veraltet. */
  loadFailed: boolean;
  /** Geänderte Einstellungen konnten noch nicht zum Server übertragen werden. */
  settingsUnsynced: boolean;
  refresh: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
  submitRound: (round: RoundInput) => Promise<SubmitOutcome>;
  /** Merkt einen Lauf beim Mitspielen sofort und überträgt ihn im Hintergrund. */
  submitSongRun: (run: Omit<SongRunInput, "id" | "localDate">) => void;
  /** Nach dem Abmelden: vergisst den geladenen Fortschritt auf diesem Gerät. Noch nicht Übertragenes bleibt. */
  forget: () => void;
}

const AppContext = createContext<Ctx | null>(null);

const CACHE_KEY = "pv-state";
const SETTINGS_KEY = "pv-pending-settings";

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

class ApiError extends Error {
  constructor(public status: number) {
    super(`Serverfehler ${status}`);
  }
}

/** Vom Server dauerhaft abgelehnt (z. B. ungültige Runde): erneut senden hilft nicht. Fehlt nur der Zugang, bleibt alles gemerkt. */
const isRejected = (e: unknown) => e instanceof ApiError && [400, 404, 413].includes(e.status);

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await appFetch(path, { ...init, headers: { "content-type": "application/json", ...init?.headers }, cache: "no-store" });
  if (!res.ok) throw new ApiError(res.status);
  return (await res.json()) as T;
}

export function applyTheme(theme: Settings["theme"]) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    localStorage.setItem("pv-theme", theme);
  } catch {}
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Geänderte, noch nicht bestätigte Einstellungen liegen über dem Stand des Servers
  const [pending, setPendingState] = useState<Partial<Settings>>({});
  const pendingRef = useRef<Partial<Settings>>({});
  const [settingsUnsynced, setSettingsUnsynced] = useState(false);
  const syncing = useRef(false);
  const flushing = useRef(false);
  const flushingRuns = useRef(false);
  const inFlight = useRef(new Set<string>());

  const setAndCache = useCallback((s: AppState) => {
    setState(s);
    setLoadFailed(false);
    writeLocal(CACHE_KEY, s);
  }, []);

  const forget = useCallback(() => {
    setState(null);
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch {}
  }, []);

  const loadState = useCallback(async () => {
    try {
      setAndCache(await api<AppState>(`/api/state?today=${localDateString()}`));
    } catch {
      setLoadFailed(true);
    }
  }, [setAndCache]);

  /** Sendet eine Runde aus der Warteschlange und entfernt sie, sobald der Server entschieden hat. */
  const sendRound = useCallback(
    async (round: QueuedRound): Promise<RoundResult> => {
      inFlight.current.add(round.id);
      try {
        const { state: next, ...result } = await api<RoundResult & { state: AppState }>(`/api/rounds?today=${localDateString()}`, {
          method: "POST",
          body: JSON.stringify(round),
        });
        dequeue(round.id);
        setAndCache(next);
        return result;
      } catch (e) {
        // Abgelehnte Runde verwerfen, damit sie die übrigen nicht blockiert
        if (isRejected(e)) dequeue(round.id);
        throw e;
      } finally {
        inFlight.current.delete(round.id);
      }
    },
    [setAndCache],
  );

  const flushQueue = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (;;) {
        const round = readQueue().find((r) => !inFlight.current.has(r.id));
        if (!round) break;
        try {
          await sendRound(round);
        } catch (e) {
          if (!isRejected(e)) break; // später erneut
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [sendRound]);

  const flushSongRuns = useCallback(async () => {
    if (flushingRuns.current) return;
    flushingRuns.current = true;
    try {
      for (let run = songRunQueue.read()[0]; run; run = songRunQueue.read()[0]) {
        try {
          const res = await api<{ state: AppState }>(`/api/song-runs?today=${localDateString()}`, { method: "POST", body: JSON.stringify(run) });
          songRunQueue.remove(run.id);
          setAndCache(res.state);
        } catch (e) {
          if (!isRejected(e)) break; // später erneut
          songRunQueue.remove(run.id);
        }
      }
    } finally {
      flushingRuns.current = false;
    }
  }, [setAndCache]);

  const submitSongRun = useCallback(
    (run: Omit<SongRunInput, "id" | "localDate">) => {
      songRunQueue.add({ ...run, id: newRoundId(), localDate: localDateString() });
      void flushSongRuns();
    },
    [flushSongRuns],
  );

  const setPending = useCallback((next: Partial<Settings>) => {
    pendingRef.current = next;
    setPendingState(next);
    writeLocal(SETTINGS_KEY, next);
  }, []);

  /** Überträgt Einstellungen nacheinander, damit schnelle Änderungen sich nicht überholen. */
  const syncSettings = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      while (Object.keys(pendingRef.current).length > 0) {
        const sent = pendingRef.current;
        let saved: Settings | null = null;
        try {
          saved = await api<Settings>(`/api/settings?today=${localDateString()}`, { method: "PUT", body: JSON.stringify(sent) });
        } catch (e) {
          if (!isRejected(e)) {
            setSettingsUnsynced(true);
            return;
          }
        }
        if (saved) {
          const settings = saved;
          setState((prev) => (prev ? { ...prev, settings } : prev));
          const cached = readLocal<AppState | null>(CACHE_KEY, null);
          if (cached) writeLocal(CACHE_KEY, { ...cached, settings });
        }
        // Was sich während der Übertragung erneut geändert hat, bleibt offen
        const latest = pendingRef.current;
        const rest = Object.entries(latest).filter(([k, v]) => sent[k as keyof Settings] !== v);
        setPending(Object.fromEntries(rest));
        if (sent.dailyGoalMinutes !== undefined && rest.length === 0) void loadState(); // Serie hängt am Ziel
      }
      setSettingsUnsynced(false);
    } finally {
      syncing.current = false;
    }
  }, [loadState, setPending]);

  const refresh = useCallback(async () => {
    await Promise.all([flushQueue(), flushSongRuns(), syncSettings()]);
    await loadState();
  }, [flushQueue, flushSongRuns, syncSettings, loadState]);

  useEffect(() => {
    const cached = readLocal<AppState | null>(CACHE_KEY, null);
    if (cached) setState(cached);
    setPending(readLocal<Partial<Settings>>(SETTINGS_KEY, {}));
    void refresh();
    void piano.preload();
    void midiKeyboard.restore();
    const stopFresh = keepFresh();
    const unlock = () => piano.unlock();
    document.addEventListener("pointerdown", unlock, { once: true });
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    return () => {
      stopFresh();
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refresh);
    };
  }, [refresh, setPending]);

  const settings = useMemo(() => ({ ...DEFAULT_SETTINGS, ...state?.settings, ...pending }), [state?.settings, pending]);

  useEffect(() => {
    piano.muted = !settings.sound;
  }, [settings.sound]);

  const themeKnown = state !== null || pending.theme !== undefined;
  useEffect(() => {
    if (themeKnown) applyTheme(settings.theme);
  }, [themeKnown, settings.theme]);

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      setPending({ ...pendingRef.current, ...patch });
      void syncSettings();
    },
    [setPending, syncSettings],
  );

  const submitRound = useCallback(
    async (input: RoundInput): Promise<SubmitOutcome> => {
      // Erst merken, dann senden: So übersteht die Runde auch einen Abbruch mitten in der Übertragung
      const round: QueuedRound = { ...input, id: newRoundId() };
      enqueue(round);
      try {
        const result = await sendRound(round);
        void flushQueue();
        return { status: "saved", result };
      } catch (e) {
        return { status: isRejected(e) ? "rejected" : "queued" };
      }
    },
    [flushQueue, sendRound],
  );

  const value = useMemo(
    () => ({ state, settings, loadFailed, settingsUnsynced, refresh, updateSettings, submitRound, submitSongRun, forget }),
    [state, settings, loadFailed, settingsUnsynced, refresh, updateSettings, submitRound, submitSongRun, forget],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp außerhalb von AppProvider");
  return ctx;
}
