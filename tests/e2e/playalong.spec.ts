import { expect, test, type Page } from "@playwright/test";
import { fakeMidi, getState, login, plug, send } from "./helpers";
import { addXml, marker, tapBar } from "./songHelpers";

/** Rechte Hand von `melody`: je Takt viermal derselbe Ton */
const BARS = [72, 74, 76, 77, 79, 81, 83, 72];
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });

async function openSong(page: Page) {
  await fakeMidi(page, "ok");
  await login(page);
  await page.goto("/einstellungen");
  await button(page, "Verbinden").click();
  await expect(page.getByTestId("midi-status")).toContainText("Testkeyboard");
  await addXml(page, "Mitspiellied");
  await button(page, "Mitspielen").click();
}
async function playBars(page: Page, from: number, to: number) {
  for (let b = from; b <= to; b++) for (let i = 0; i < 4; i++) await send(page, BARS[b - 1]);
}

test("ein Stück mit der rechten Hand: warten, Fehler, Hilfe, Auswertung, Stelle üben", async ({ page }) => {
  await openSong(page);
  await button(page, "Links").click();
  await expect(button(page, "Begleitung")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Start").click();
  await expect(page.getByTestId("faellig")).toHaveCount(1);
  await page.waitForTimeout(700);
  await expect(marker(page)).toHaveAttribute("data-measure", "1"); // wartet

  await send(page, 60); // richtige Note, falsche Oktave
  await expect(page.getByTestId("falsch")).toHaveText("c'");
  await expect(page.getByTestId("hilfe")).toHaveCount(0);
  await send(page, 61);
  await expect(page.getByTestId("hilfe")).toHaveText("c''");
  await playBars(page, 1, 7);
  await expect(marker(page)).toHaveAttribute("data-measure", "8");
  await expect(page.getByTestId("hilfe")).toHaveCount(0);
  await playBars(page, 8, 8);

  const result = page.getByTestId("auswertung");
  await expect(result).toContainText("Durchgespielt");
  await expect(result).toContainText("96 %");
  await expect(result).toContainText("31 von 32");

  // Die Stelle wird zur Schleife und läuft sofort los
  await result.getByRole("button", { name: "Takt 1" }).click();
  await expect(page.locator(".bar-mark--loop")).toHaveCount(1);
  const lap = page.getByTestId("durchgang");
  await send(page, 1);
  await playBars(page, 1, 1);
  await expect(lap).toHaveText("Durchgang 1: 1 falscher Ton");
  await playBars(page, 1, 1);
  await expect(lap).toContainText("ohne Fehler (1 von 3)");
  await playBars(page, 1, 1);
  await playBars(page, 1, 1);
  await expect(lap).toContainText("Die Stelle sitzt");
  await button(page, "Ganzes Stück spielen").click();
  await expect(page.locator(".bar-mark--loop")).toHaveCount(0);
  await button(page, "Stopp").click();
  await expect(result).toHaveCount(0); // noch nichts gespielt
  await expect(page.locator(".practice-strip")).toContainText("Zuletzt gehakt");

  await expect.poll(() => page.evaluate(() => localStorage.getItem("pv-pending-song-runs"))).toBe("[]");
  expect((await getState(page)).todayMs).toBeGreaterThan(500);
  await page.getByRole("link", { name: "Zurück zu den Songs" }).click();
  await expect(page.getByRole("link", { name: /Mitspiellied/ })).toContainText("Rechts 96 %");

  // Beim nächsten Öffnen sind Hände und Hakstellen noch da
  await page.getByRole("link", { name: /Mitspiellied/ }).click();
  await button(page, "Mitspielen").click();
  await expect(button(page, "Takt 1")).toBeVisible();
});

test("beide Hände, mittendrin beginnen, abbrechen und Kabel gezogen", async ({ page }) => {
  await openSong(page);
  await tapBar(page, 3);
  await button(page, "Start").click();
  await expect(marker(page)).toHaveAttribute("data-measure", "3");
  await expect(page.getByTestId("faellig")).toHaveCount(2);
  await send(page, 76);
  await expect(page.locator(".due-note--hit")).toHaveCount(1);
  await send(page, 52);
  await expect(page.getByTestId("faellig")).toHaveCount(1); // zweites Viertel nur rechts

  await plug(page, false);
  await expect(page.locator(".practice-strip")).toContainText("Kein Keyboard gefunden");
  await plug(page, true);
  await tapBar(page, 5); // springt im Lauf
  await expect(marker(page)).toHaveAttribute("data-measure", "5");
  await send(page, 55);
  await send(page, 79);
  await send(page, 1);
  await button(page, "Stopp").click();
  const result = page.getByTestId("auswertung");
  await expect(result).toContainText("Bis hierhin");
  await expect(result).toContainText("1 von 2");
  await button(page, "Schließen").click();
  await expect(marker(page)).toHaveAttribute("data-measure", "5");

  // Eine Hand bleibt immer übrig
  await button(page, "Links").click();
  await button(page, "Rechts").click();
  await expect(button(page, "Links")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Rechts")).toHaveAttribute("aria-pressed", "false");

  // Abgebrochenes zählt nicht als Ergebnis
  await page.goto("/songs");
  await expect(page.getByRole("link", { name: /Mitspiellied/ }).first()).toBeVisible();
  await expect(page.getByText("Beide")).toHaveCount(0);
});

test("Hilfe nach langem Zögern; ohne Keyboard steht da, was fehlt", async ({ page }) => {
  await openSong(page);
  await button(page, "Start").click();
  await expect(page.getByTestId("hilfe")).toHaveText("c  c''", { timeout: 8000 });
  await page.goto("/einstellungen");
  await button(page, "Trennen").click();
  await page.goBack();
  await button(page, "Mitspielen").click();
  await expect(button(page, "Start")).toBeDisabled();
  await page.getByRole("link", { name: "Jetzt verbinden" }).click();
  await expect(page).toHaveURL(/einstellungen/);
});
