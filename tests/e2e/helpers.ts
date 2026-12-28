import { expect, type Page } from "@playwright/test";

export async function login(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Passwort").fill("test-passwort");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.getByRole("region", { name: "Tagesziel" })).toBeVisible();
}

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
