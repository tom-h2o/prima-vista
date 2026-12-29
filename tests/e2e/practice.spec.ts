import { expect, test } from "@playwright/test";
import { answer, currentNote, getState, getStats, login, play, press, queueLength, round, start, waitForNext, origin } from "./helpers";

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("eine lange Pause zählt nicht als Übungszeit", async ({ page }) => {
  const before = (await getState(page)).todayMs;
  await page.clock.install();
  await start(page);
  await press(page, await currentNote(page));
  await page.clock.runFor(300);
  await page.clock.fastForward(45 * 60_000);
  await page.getByRole("button", { name: "Übung beenden" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect.poll(async () => (await getState(page)).todayMs).toBeGreaterThan(before);
  expect((await getState(page)).todayMs - before).toBeLessThan(60_000);
});

test("Schließen direkt nach der letzten Note wertet die Runde", async ({ page }) => {
  const level = (await getState(page)).unlockedLevel;
  await start(page, level);
  for (let i = 0; i < 19; i++) {
    const { before } = await answer(page, true);
    await waitForNext(page, before);
  }
  await answer(page, false);
  await page.getByRole("button", { name: "Übung beenden" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect.poll(async () => (await getState(page)).unlockedLevel).toBe(level + 1);
});

test("die Zurück-Taste speichert die angefangene Runde", async ({ page }) => {
  const before = (await getStats(page)).rounds;
  await page.getByRole("button", { name: /^Level 1:/ }).click();
  await page.getByRole("button", { name: /Start/ }).click();
  await play(page, 3);
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect.poll(async () => (await getStats(page)).rounds).toBe(before + 1);
});

test("Abbrechen zeigt kein Ergebnis", async ({ page }) => {
  await start(page);
  await play(page, 1);
  await page.evaluate(() => {
    const w = window as unknown as { seen: boolean };
    w.seen = false;
    new MutationObserver(() => (w.seen ||= !!document.querySelector("[data-testid=results]"))).observe(document.body, { subtree: true, childList: true });
  });
  await page.getByRole("button", { name: "Übung beenden" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect.poll(() => queueLength(page)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { seen: boolean }).seen)).toBe(false);
});

test("der 90-%-Hinweis fehlt, wenn das nächste Level schon offen ist", async ({ page }) => {
  const answers = Array.from({ length: 20 }, () => ({ clef: "treble", midi: 64, pressed: 64, timeMs: 900 }));
  await page.request.post("/api/rounds", { headers: origin(page), data: round({ completed: true, answers }) });
  await start(page);
  await play(page, 20, 3);
  await expect(page.getByTestId("result-score")).toHaveText("17 / 20");
  await expect(page.getByTestId("results")).not.toContainText("öffnet sich das nächste Level");
});

test("ein schmales Fenster am Mac zeigt die Übung, nicht den Drehhinweis", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 720, height: 900 }, isMobile: false, hasTouch: false });
  const page = await ctx.newPage();
  await login(page);
  await start(page);
  await expect(page.getByText("Bitte dreh dein Gerät ins Querformat.")).toBeHidden();
  await ctx.close();
});

test("Klaviertasten lassen sich mit Enter und Leertaste spielen", async ({ page }) => {
  await start(page);
  const before = String(await currentNote(page));
  await page.locator(`.keyboard [data-midi="${before}"]`).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("progress")).toHaveText("1 / 20");
  await waitForNext(page, before);
  await page.locator(`.keyboard [data-midi="${await currentNote(page)}"]`).focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("progress")).toHaveText("2 / 20");
});

test("ein Rechtsklick auf eine Taste zählt nicht als Antwort", async ({ page }) => {
  await start(page);
  await page.locator(".keyboard .key--white").first().click({ button: "right" });
  await expect(page.getByTestId("progress")).toHaveText("0 / 20");
});

test("Leveltitel passen in ihre Karten und verdecken das Schloss nicht", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const problems = await page.locator(".level-card").evaluateAll((cards) =>
    cards.flatMap((card) => {
      const box = card.getBoundingClientRect();
      const lock = card.querySelector(".lock")?.getBoundingClientRect();
      return [...card.querySelectorAll("span")].flatMap((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].flatMap((r) => {
          const out = r.right > box.right;
          const hit = lock && r.right > lock.left && r.top < lock.bottom && r.bottom > lock.top;
          return out || hit ? [el.textContent] : [];
        });
      });
    }),
  );
  expect(problems).toEqual([]);
});
