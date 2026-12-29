import { expect, test, type Page } from "@playwright/test";
import { getState, login, passGate, play, queueLength, start } from "./helpers";
import { melody } from "./songHelpers";

const appPort = () => Number(new URL(test.info().project.use.baseURL!).port);
const mode = (query = "") => fetch(`http://localhost:${appPort() + 500}/mode?${query}`);
const gate = (page: Page) => page.getByRole("dialog", { name: "Anmelden" });
const toast = (page: Page) => page.locator(".access-toast");
const expire = (page: Page) => page.context().clearCookies({ name: "040labs_token" });
const endSession = (page: Page) => page.context().clearCookies();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** Als käme man zur App zurück: Sie gleicht dann ab */
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test.afterEach(() => mode());

test("Anmelden führt zurück zur selben Adresse, ein abgelaufener Zugang fällt nicht auf", async ({ page }) => {
  await login(page, "/ueben?level=1&modus=zeit");
  await expect(page).toHaveURL(/\/ueben\?level=1&modus=zeit$/);

  await page.goto("/einstellungen");
  await expire(page);
  await button(page, "Mehr").click();
  await expect.poll(async () => (await getState(page)).settings?.dailyGoalMinutes).toBe(6);
  await expire(page);
  await page.goto("/statistik");
  await expect(page.getByRole("heading", { name: "Statistik" })).toBeVisible();
  await expect.poll(async () => (await page.request.get("/api/me")).status()).toBe(200);
  await expire(page);
  await page.goto("/songs");
  await expect(page.getByText(/Noch keine Songs/)).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
});

test("Sitzung endet mitten in der Übung: Runde bleibt und wird nach dem Anmelden übertragen", async ({ page }) => {
  await login(page);
  await start(page);
  await endSession(page);
  await play(page, 20);
  await expect(page.getByText("wird nach dem Anmelden übertragen")).toBeVisible();
  expect(await queueLength(page)).toBe(1);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Tagesziel" })).toBeVisible();
  await toast(page).getByRole("button", { name: "Anmelden" }).click();
  await passGate(page);
  await expect.poll(() => queueLength(page)).toBe(0);
  expect((await getState(page)).todayMs).toBeGreaterThan(0);
});

test("Sitzung endet beim Speichern eines Songs: Eingaben bleiben, neuer Tab hilft", async ({ page, context }) => {
  await login(page);
  await page.goto("/songs/neu");
  await page.getByLabel("Notendatei").setInputFiles({ name: "lied.musicxml", mimeType: "application/xml", buffer: Buffer.from(melody) });
  await page.getByLabel("Titel").fill("Bleibt stehen");
  await expect(button(page, "Speichern")).toBeEnabled();
  await endSession(page);
  await button(page, "Speichern").click();
  await expect(page.getByText(/Du bist abgemeldet\. Melde dich an/)).toBeVisible();
  await expect(page.getByLabel("Titel")).toHaveValue("Bleibt stehen");

  await toast(page).getByRole("button", { name: "Anmelden" }).click();
  await expect(toast(page)).toContainText("noch etwas ungespeichert");
  const [tab] = await Promise.all([context.waitForEvent("page"), button(page, "Neuer Tab").click()]);
  await tab.locator(".access-toast").getByRole("button", { name: "Anmelden" }).click();
  await passGate(tab);
  await tab.close();
  await button(page, "Speichern").click();
  await expect(page).toHaveURL(/\/songs\/\d+$/);
  await expect(page.getByRole("heading", { name: "Bleibt stehen" })).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
});

test("Pforte gestört: nicht als abgemeldet behandeln, nichts verlieren", async ({ page }) => {
  await login(page);
  await start(page);
  await mode("down=1");
  await expire(page);
  await play(page, 20);
  await expect(page.getByText(/Offline gespeichert/)).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/Anmeldung gerade nicht prüfbar/)).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  await expect(gate(page)).toHaveCount(0);
  await page.goto("/songs");
  await expect(page.getByText(/lässt sich gerade nicht prüfen/)).toBeVisible();
  expect(await queueLength(page)).toBe(1);
  await mode();
  await comeBack(page);
  await expect.poll(() => queueLength(page)).toBe(0);
});

for (const [name, query] of [["nicht freigeschaltet", "access=0"], ["nur Rolle user", "role=user"]]) {
  test(`Kein Zugang ohne Schleife, Wartendes bleibt: ${name}`, async ({ page }) => {
    await login(page);
    await page.evaluate(() => localStorage.setItem("pv-pending-rounds", JSON.stringify([{ id: "warte-1", mode: "count" }])));
    await mode(query);
    await expire(page);
    let loads = 0;
    page.on("request", (r) => r.isNavigationRequest() && loads++);
    await page.goto("/");
    const card = page.getByRole("dialog", { name: "Kein Zugang" });
    await expect(card).toBeVisible();
    await page.waitForTimeout(1000);
    expect(loads).toBe(1);
    expect(await queueLength(page)).toBe(1);
    await button(page, "Erneut prüfen").click();
    await expect(card).toBeVisible();
    await expect(button(page, "Erneut prüfen")).toBeEnabled(); // Prüfung beendet
    await expect(card).toBeVisible();
    await page.evaluate(() => localStorage.removeItem("pv-pending-rounds"));
    await mode();
    await button(page, "Erneut prüfen").click();
    await expect(card).toHaveCount(0);
  });
}

test("Abmelden schließt die App, scheitert es, bleibt sie offen", async ({ page }) => {
  await login(page);
  await page.goto("/einstellungen");
  await expect(page.getByText("von allen 040labs-Apps")).toBeVisible();
  await page.route("**/api/logout", (r) => r.abort());
  await button(page, "Abmelden").click();
  await expect(page.getByText("Das hat nicht geklappt")).toBeVisible();
  await page.unroute("**/api/logout");
  await button(page, "Abmelden").click();
  await expect(page.getByRole("heading", { name: "Pforte" })).toBeVisible();
  expect((await page.request.get(`http://localhost:${appPort()}/api/state`)).status()).toBe(401);
  await page.goto("/");
  await expect(gate(page)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("pv-state"))).toBeNull();
});

test("ohne Anmeldung kommen auch über Seiten keine Daten heraus", async ({ page }) => {
  await login(page);
  await page.goto("/songs/neu");
  await page.getByLabel("Notendatei").setInputFiles({ name: "lied.musicxml", mimeType: "application/xml", buffer: Buffer.from(melody) });
  await page.getByLabel("Titel").fill("Geheimlied");
  await button(page, "Speichern").click();
  await expect(page).toHaveURL(/\/songs\/\d+$/);
  const path = new URL(page.url()).pathname;
  expect(await (await page.request.get("/api/songs")).text()).toContain("Geheimlied"); // Gegenprobe
  await endSession(page);
  for (const p of ["/", "/songs", path, `${path}/pruefen`, "/statistik"]) {
    for (const headers of [{ accept: "text/html" }, { RSC: "1" }] as Record<string, string>[]) expect(await (await page.request.get(p, { headers })).text()).not.toContain("Geheimlied");
  }
});

test("alte Adresse zeigt den Umzug und was dort noch wartet", async ({ page, baseURL }) => {
  await page.route("https://prima-vista-rho.vercel.app/**", async (route) => {
    const u = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: baseURL + u.pathname + u.search }) });
  });
  await page.addInitScript(() => localStorage.setItem("pv-pending-rounds", JSON.stringify([{ id: "a" }, { id: "b" }])));
  await page.goto("https://prima-vista-rho.vercel.app/songs");
  await expect(page.getByRole("heading", { name: "Prima Vista ist umgezogen" })).toBeVisible();
  await expect(page.getByRole("alert").first()).toContainText("2 Übungen sind nur auf diesem Gerät");
  await expect(page.getByRole("link", { name: "Zur neuen Adresse" })).toHaveAttribute("href", "https://prima-vista.040labs.de/songs");
  expect(await queueLength(page)).toBe(2);
});

test("die Oberfläche leitet nirgends mehr zum alten Passwort", async ({ page }) => {
  await page.goto("/login");
  await expect(gate(page)).toBeVisible();
});
