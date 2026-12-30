import { expect, test } from "@playwright/test";
import { answer, getState, getStats, localDate, login, play, QUEUE, queueLength, round, start, origin } from "./helpers";

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("eine abgelehnte Runde wird nicht als offline gespeichert gemeldet", async ({ page }) => {
  await page.route("**/api/rounds**", (r) => r.fulfill({ status: 400, json: { error: "Ungültige Runde" } }));
  await start(page);
  await play(page, 20);
  await expect(page.getByTestId("results")).toContainText("konnte nicht gespeichert werden");
  await expect(page.getByTestId("results")).not.toContainText("Offline gespeichert");
  expect(await queueLength(page)).toBe(0);
});

test("eine Runde zählt nur einmal, wenn die Antwort des Servers verloren geht", async ({ page }) => {
  const before = (await getStats(page)).rounds;
  let n = 0;
  await page.route("**/api/rounds**", async (r) => {
    if (n++ > 0) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await start(page);
  await play(page, 20);
  await expect(page.getByTestId("results")).toContainText("Offline gespeichert");
  await page.goto("/");
  await expect.poll(() => queueLength(page)).toBe(0);
  expect((await getStats(page)).rounds).toBe(before + 1);
});

test("eine Offline-Runde geht nicht verloren, während ältere nachgesendet werden", async ({ page }) => {
  const before = (await getStats(page)).rounds;
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let n = 0;
  await page.route("**/api/rounds**", async (r) => {
    if (n++ > 0) return r.abort();
    await held;
    await r.continue();
  });
  await start(page);
  await page.evaluate(([k, q]) => {
    localStorage.setItem(k as string, JSON.stringify(q));
    window.dispatchEvent(new Event("online"));
  }, [QUEUE, [round()]] as const);
  await play(page, 20);
  await expect(page.getByTestId("results")).toContainText("Offline gespeichert");
  release();
  await expect.poll(() => queueLength(page)).toBe(1);
  await page.unroute("**/api/rounds**");
  await page.goto("/");
  await expect.poll(() => queueLength(page)).toBe(0);
  expect((await getStats(page)).rounds).toBe(before + 2);
});

test("bei zähem Netz erscheint das Ergebnis trotzdem und wird nachgetragen", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/rounds**", async (r) => {
    await held;
    await r.continue();
  });
  await start(page);
  await play(page, 20);
  const results = page.getByTestId("results");
  await expect(results).toContainText("wird später übertragen", { timeout: 8_000 });
  await expect(results.getByTestId("result-score")).toHaveText("20 / 20");
  release();
  await expect(results).not.toContainText("wird später übertragen");
  await expect(results).not.toContainText("nicht gespeichert");
  expect(await queueLength(page)).toBe(0);
});

test("ohne erreichbaren Server erscheint ein Hinweis statt einer leeren Seite", async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.route("**/api/state**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.goto("/");
  await expect(page.getByText("Dein Fortschritt konnte nicht geladen werden.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Level 1:/ })).toHaveCount(0);
  await page.goto("/ueben?level=1&modus=anzahl");
  await expect(page.getByText("Dein Fortschritt konnte nicht geladen werden.")).toBeVisible();
  await page.unroute("**/api/state**");
  await page.getByRole("button", { name: "Erneut versuchen" }).click();
  await expect(page.getByRole("button", { name: /Start/ })).toBeVisible();
});

test("mit altem Stand weist die Startseite auf die fehlende Verbindung hin", async ({ page }) => {
  await page.route("**/api/state**", (r) => r.abort());
  await page.reload();
  await expect(page.getByText(/Keine Verbindung/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Level 1:/ })).toBeEnabled();
});

test("offline geänderte Einstellungen bleiben erhalten und werden nachgesendet", async ({ page }) => {
  const names = page.getByRole("switch", { name: "Notennamen auf den Tasten" });
  await page.goto("/einstellungen");
  const target = !(await getState(page)).settings.showNoteNames;
  await expect(names).toHaveAttribute("aria-checked", String(!target));
  await page.route("**/api/settings**", (r) => r.abort());
  await names.click();
  await expect(page.getByText(/sobald wieder eine Verbindung besteht/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/sobald wieder eine Verbindung besteht/)).toBeVisible();
  await expect(names).toHaveAttribute("aria-checked", String(target));
  await page.unroute("**/api/settings**");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(/sobald wieder eine Verbindung besteht/)).toHaveCount(0);
  expect((await getState(page)).settings.showNoteNames).toBe(target);
});

test("schnelles Tippen am Tagesziel verliert keinen Schritt", async ({ page }) => {
  await page.request.put("/api/settings", { headers: origin(page), data: { dailyGoalMinutes: 5 } });
  await page.route("**/api/settings**", async (r) => {
    await new Promise((s) => setTimeout(s, 250));
    await r.continue();
  });
  await page.goto("/einstellungen");
  await expect(page.getByTestId("goal")).toHaveText("5 Min.");
  for (let i = 0; i < 10; i++) {
    await page.getByRole("button", { name: "Mehr" }).click();
    await page.waitForTimeout(110);
    await expect(page.getByTestId("goal")).toHaveText(`${6 + i} Min.`, { timeout: 50 });
  }
  await expect.poll(async () => (await getState(page)).settings.dailyGoalMinutes).toBe(15);
  await expect(page.getByTestId("goal")).toHaveText("15 Min.");
});

test("nach dem Nachsenden einer Runde von gestern zeigt die Startseite weiter heute", async ({ page }) => {
  await page.request.post("/api/rounds", { headers: origin(page), data: round({ durationMs: 6 * 60_000 }) });
  await start(page);
  await page.evaluate(([k, q]) => localStorage.setItem(k as string, JSON.stringify(q)), [QUEUE, [round({ localDate: localDate(-1) })]] as const);
  await answer(page, true);
  await page.getByRole("button", { name: "Übung beenden" }).click();
  await expect.poll(() => queueLength(page)).toBe(0);
  const minutes = Math.floor((await getState(page)).todayMs / 60_000);
  await expect(page.locator(".hero-text")).toContainText(`${minutes} von`);
});
