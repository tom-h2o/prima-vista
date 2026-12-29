import { expect, type Page } from "@playwright/test";

/** Meldet sich an der Ersatz-Pforte an. `path` ist die Adresse, mit der es beginnt und endet. */
export async function login(page: Page, path = "/") {
  await page.goto(path);
  await page.getByRole("dialog", { name: "Anmelden" }).getByRole("button", { name: "Anmelden" }).click();
  await passGate(page);
  if (path === "/") await expect(page.getByRole("region", { name: "Tagesziel" })).toBeVisible();
}
/** Auf der Seite der Pforte: anmelden und zurück */
export async function passGate(page: Page) {
  await expect(page.getByRole("heading", { name: "Pforte" })).toBeVisible();
  await page.getByRole("link", { name: "Anmelden" }).click();
  await expect(page.getByRole("heading", { name: "Pforte" })).toHaveCount(0);
}
/** Herkunft, die der Server bei schreibenden Anfragen verlangt */
export const origin = (page: Page) => ({ origin: new URL(page.url()).origin });

export const stage = (page: Page) => page.locator(".stage .staff");

export async function currentNote(page: Page): Promise<number> {
  return Number(await stage(page).getAttribute("data-midi"));
}

export async function press(page: Page, midi: number) {
  await page.locator(`.keyboard [data-midi="${midi}"]`).dispatchEvent("pointerdown");
}

/** Beantwortet die aktuelle Note und wartet auf die nächste. */
export async function answer(page: Page, correct: boolean) {
  const midi = await currentNote(page);
  const before = await stage(page).getAttribute("data-midi");
  await press(page, correct ? midi : midi + 2);
  return { midi, before };
}

export async function waitForNext(page: Page, before: string | null) {
  await expect(stage(page)).not.toHaveAttribute("data-midi", before ?? "");
}

export const QUEUE = "pv-pending-rounds";

export function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const round = (o: object = {}) => ({
  mode: "count",
  level: 1,
  durationMs: 60_000,
  completed: false,
  localDate: localDate(),
  answers: [{ clef: "treble", midi: 64, pressed: 64, timeMs: 900 }],
  ...o,
});
export const getState = async (page: Page) => (await page.request.get(`/api/state?today=${localDate()}`)).json();
export const getStats = async (page: Page) => (await page.request.get(`/api/stats?today=${localDate()}`)).json();
export const queueLength = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]").length, QUEUE);

export async function start(page: Page, level = 1) {
  await page.goto(`/ueben?level=${level}&modus=anzahl`);
  await page.getByRole("button", { name: /Start/ }).click();
}
export async function play(page: Page, total: number, wrong = 0) {
  for (let i = 0; i < total; i++) {
    const { before } = await answer(page, i >= wrong);
    if (i < 19) await waitForNext(page, before);
  }
}

/* ---------- Keyboard über MIDI ---------- */

type Midi = { send: (...d: number[]) => void; plug: (on: boolean) => void };
export const send = (page: Page, midi: number) => page.evaluate((m) => (window as unknown as { midi: Midi }).midi.send(0x90, m, 80), midi);
export const plug = (page: Page, on: boolean) => page.evaluate((o) => (window as unknown as { midi: Midi }).midi.plug(o), on);

/** Ersetzt Web MIDI im Browser durch ein Keyboard, das der Test spielt. "none" = Browser ohne MIDI */
export async function fakeMidi(page: Page, mode: "ok" | "denied" | "none") {
  await page.addInitScript((mode) => {
    if (mode === "none") {
      delete (Navigator.prototype as unknown as Record<string, unknown>).requestMIDIAccess;
      return;
    }
    const input = { name: "Testkeyboard", state: "connected", onmidimessage: null as null | ((e: unknown) => void) };
    const access = { inputs: new Map([["1", input]]), onstatechange: null as null | (() => void) };
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => {
        if (mode === "denied") throw new DOMException("nein", "NotAllowedError");
        return access;
      },
    });
    (window as unknown as { midi: Midi }).midi = {
      send: (...d) => input.onmidimessage?.({ data: new Uint8Array(d) }),
      plug: (on) => {
        input.state = on ? "connected" : "disconnected";
        access.onstatechange?.();
      },
    };
  }, mode);
}
