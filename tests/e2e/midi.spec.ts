import { expect, test } from "@playwright/test";
import { currentNote, fakeMidi, login, plug, send, stage, start } from "./helpers";

test("Keyboard verbinden, prüfen und eine Runde darauf spielen", async ({ page }) => {
  await fakeMidi(page, "ok");
  await login(page);
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Verbinden" }).click();
  const status = page.getByTestId("midi-status");
  await expect(status).toContainText("Testkeyboard");
  await send(page, 60);
  await expect(status).toContainText("Zuletzt gespielt: c'");
  await expect(page.getByRole("switch", { name: "Ton aus der App" })).toHaveAttribute("aria-checked", "false");

  // bleibt nach dem Neuladen verbunden
  await start(page);
  await expect(page.getByText("Keyboard verbunden")).toBeAttached();

  // richtige Note in der falschen Oktave: außerhalb der sichtbaren Tasten, trotzdem verständlich
  const first = await currentNote(page);
  await send(page, first - 36);
  await expect(page.getByTestId("wrong-feedback")).toContainText("Gespielt:");
  await expect(stage(page)).not.toHaveAttribute("data-midi", String(first));

  for (let i = 1; i < 20; i++) {
    const note = await currentNote(page);
    await send(page, note);
    if (i < 19) await expect(stage(page)).not.toHaveAttribute("data-midi", String(note));
  }
  await expect(page.getByTestId("result-score")).toHaveText("19 / 20");
});

test("Kabel gezogen: Hinweis in der Übung, Bildschirm-Tastatur geht weiter", async ({ page }) => {
  await fakeMidi(page, "ok");
  await login(page);
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Verbinden" }).click();
  await expect(page.getByTestId("midi-status")).toContainText("Testkeyboard");
  await start(page);
  await plug(page, false);
  await expect(page.getByText("Keyboard getrennt")).toBeVisible();
  const note = await currentNote(page);
  await page.locator(`.keyboard [data-midi="${note}"]`).dispatchEvent("pointerdown");
  await expect(page.getByTestId("progress")).toHaveText("1 / 20");
  await plug(page, true);
  await expect(page.getByText("Keyboard getrennt")).toBeHidden();

  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Trennen" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Verbinden" })).toBeVisible();
});

test("Browser ohne MIDI und abgelehnter Zugriff werden erklärt", async ({ page, context }) => {
  await fakeMidi(page, "none");
  await login(page);
  await page.goto("/einstellungen");
  await expect(page.getByTestId("midi-status")).toContainText("Chrome oder Edge");
  await expect(page.getByRole("button", { name: "Verbinden" })).toHaveCount(0);

  const other = await context.newPage();
  await fakeMidi(other, "denied");
  await other.goto("/einstellungen");
  await other.getByRole("button", { name: "Verbinden" }).click();
  await expect(other.getByTestId("midi-status")).toContainText("blockiert");
  await expect(other.getByRole("button", { name: "Verbinden" })).toBeVisible();
});
