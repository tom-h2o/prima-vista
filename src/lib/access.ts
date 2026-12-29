// Stand der Anmeldung im Browser. Die App startet immer; ob der Zugang gilt, zeigen die Antworten des Servers.
import { useSyncExternalStore } from "react";
import { AccessError, accessStatus, ownFetch } from "./pforte";

/** unreachable = der Zugang ist abgelaufen und die Pforte antwortet gerade nicht */
export type AccessState = "ok" | AccessError["reason"];

let state: AccessState = "ok";
const listeners = new Set<() => void>();
function set(next: AccessState) {
  if (next === state) return;
  state = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useAccess = () => useSyncExternalStore(subscribe, () => state, () => "ok" as const);

let asked = 0;
/** Etwas ließ sich nicht speichern: den Hinweis zum Anmelden wieder zeigen, auch wenn er weggetippt war */
export function askAgain(): void {
  asked++;
  listeners.forEach((l) => l());
}
export const useAsked = () => useSyncExternalStore(subscribe, () => asked, () => 0);

/** Wie `fetch` für die eigene Schnittstelle: erneuert einen abgelaufenen Zugang still und wiederholt einmal. */
export async function appFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    const res = await ownFetch(url, init);
    set("ok");
    return res;
  } catch (e) {
    if (e instanceof AccessError) set(e.reason);
    throw e;
  }
}

/** Prüft und erneuert den Zugang; für Anfragen, die danach nicht wiederholt werden können */
export async function checkAccess(): Promise<void> {
  const { status } = await accessStatus({ role: "admin" });
  set(status);
  if (status !== "ok") throw new AccessError(status);
}

export const ACCESS_TEXT: Record<AccessError["reason"], string> = {
  "signed-out": "Du bist abgemeldet. Melde dich an und versuche es dann noch einmal.",
  "no-access": "Dein Konto hat keinen Zugang zu Prima Vista.",
  unreachable: "Die Anmeldung lässt sich gerade nicht prüfen. Versuche es gleich noch einmal.",
};

/* Ungespeichertes auf der Seite: Dann führt „Anmelden“ nicht einfach weg. */
const unsaved = new Set<object>();
export function holdUnsaved(): () => void {
  const key = {};
  unsaved.add(key);
  return () => void unsaved.delete(key);
}
export const hasUnsaved = () => unsaved.size > 0;
