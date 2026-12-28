import { expect, test, type Page } from "@playwright/test";
import { fakeAnthropic, type FakeApi, type FakeReply } from "../fake-anthropic";
import { attrs, bar, doc } from "../unit/songs/fixture";
import { login } from "./helpers";

const tempo = '<direction><sound tempo="120"/></direction>';
const chord = '<harmony><root><root-step>B</root-step></root><kind text="m7">minor-seventh</kind></harmony>';
/** Acht eigene Takte */
const melody = doc([attrs() + tempo + bar("C", chord), bar("D"), bar("E"), bar("F"), bar("G"), bar("A"), bar("B"), bar("C")]);

const ready = (page: Page) => expect(page.locator(".score[data-ready]")).toBeVisible();
const marker = (page: Page) => page.getByTestId("marke");

async function addXml(page: Page, title: string, xml = melody) {
  await page.goto("/songs/neu");
  await page.getByLabel("Notendatei").setInputFiles({ name: "lied.musicxml", mimeType: "application/xml", buffer: Buffer.from(xml) });
  await expect(page.getByText("MusicXML, wird direkt übernommen")).toBeVisible();
  await page.getByLabel("Titel").fill(title);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page).toHaveURL(/\/songs\/\d+$/);
  await ready(page);
}

/** Tippt die Mitte eines Taktes an (Nummer ab 1). */
async function tapBar(page: Page, n: number) {
  const r = (await page.locator(`#osmd-m${n - 1}-0`).boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
}

test.describe("Songs", () => {
  test("MusicXML hochladen, abspielen, Einstellungen bleiben, umbenennen und löschen", async ({ page }) => {
    await login(page);
    await page.getByRole("link", { name: "Songs" }).click();
    await expect(page.getByText("Noch keine Songs")).toBeVisible();
    await addXml(page, "Testlied");
    await expect(page.locator(".score")).toHaveAttribute("data-measures", "8");
    await expect(page.locator(".score")).toContainText("Hm7");
    await expect(page.locator(".tempo-value")).toContainText("120 BPM");

    // Vorzählen, dann läuft die Marke los
    await page.getByRole("button", { name: "Abspielen" }).click();
    await expect(page.locator(".count-in")).toHaveText(/[1-4]/);
    await expect(marker(page)).toHaveAttribute("data-measure", "2", { timeout: 15_000 });
    await expect(page.locator(".count-in")).toHaveText("");
    await page.getByRole("button", { name: "Pause" }).click();

    // Tempo und Hände merkt sich der Song
    await page.getByRole("button", { name: "Langsamer" }).click();
    await page.getByRole("button", { name: "Langsamer" }).click();
    await expect(page.locator(".tempo-value")).toContainText("108 BPM");
    const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok());
    await page.getByRole("button", { name: "Links" }).click();
    await saved;
    await page.reload();
    await ready(page);
    await expect(page.locator(".tempo-value")).toContainText("90 %");
    await expect(page.getByRole("button", { name: "Links" })).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: "Song bearbeiten" }).click();
    await page.getByLabel("Titel").fill("Neuer Name");
    await page.getByRole("button", { name: "Speichern" }).click();
    await page.getByRole("link", { name: "Zurück zu den Songs" }).click();
    await page.getByRole("link", { name: /Neuer Name/ }).click();
    await page.getByRole("button", { name: "Song bearbeiten" }).click();
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Löschen" }).click();
    await expect(page.getByText("Noch keine Songs")).toBeVisible();
  });

  test("Takt antippen und Schleife", async ({ page }) => {
    await login(page);
    await addXml(page, "Schleifenlied");
    await tapBar(page, 3);
    await expect(marker(page)).toHaveAttribute("data-measure", "3");

    await page.getByRole("button", { name: "Schleife" }).click();
    await tapBar(page, 2);
    await expect(page.getByText("Tippe jetzt den letzten Takt an")).toBeVisible();
    await tapBar(page, 1);
    await expect(page.locator(".song-loop")).toHaveText("1–2");
    await expect(page.locator(".bar-mark--loop")).toHaveCount(2);

    // 150 %: zwei Takte dauern 2,7 s; nach Takt 2 folgt wieder Takt 1
    for (let i = 0; i < 10; i++) await page.getByRole("button", { name: "Schneller" }).click();
    await page.getByRole("button", { name: "Abspielen" }).click();
    await expect(marker(page)).toHaveAttribute("data-measure", "2", { timeout: 15_000 });
    await expect(marker(page)).toHaveAttribute("data-measure", "1", { timeout: 15_000 });
    await expect(marker(page)).toHaveAttribute("data-measure", "2", { timeout: 15_000 });
    await page.locator(".song-loop").click();
    await expect(page.locator(".bar-mark--loop")).toHaveCount(0);
  });

  test("eine Korrektur lässt die Anzeige an ihrer Stelle", async ({ page }) => {
    await login(page);
    await addXml(page, "Langes Lied", doc([attrs() + bar("C"), ...Array.from({ length: 39 }, () => bar("D"))]));
    await page.goto(`${page.url()}/pruefen`);
    await ready(page);
    const head = page.locator("#osmd-m30-0 .vf-notehead").first();
    await head.scrollIntoViewIfNeeded();
    const b = (await head.boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.locator(".review-info")).toContainText("Takt 31");
    const sheet = page.locator(".song-sheet");
    // Jeden Sprung mitschreiben, auch kurze
    await sheet.evaluate((el) => {
      const w = window as unknown as { tops: number[] };
      w.tops = [el.scrollTop];
      el.addEventListener("scroll", () => w.tops.push(el.scrollTop));
    });
    const before = await page.locator("#osmd-m30-0").innerHTML();
    await page.getByRole("button", { name: "Höher" }).click();
    await expect(page.locator(".review-info")).toContainText("Dis");
    await expect.poll(() => page.locator("#osmd-m30-0").innerHTML()).not.toBe(before);
    await page.waitForTimeout(300);
    const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
    expect(tops[0]).toBeGreaterThan(100);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(5);
  });

  test("falsche Dateien werden verständlich abgelehnt", async ({ page }) => {
    await login(page);
    await page.goto("/songs/neu");
    const file = page.getByLabel("Notendatei");
    await file.setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("Hallo") });
    await expect(page.getByRole("alert").filter({ hasText: "keine lesbare MusicXML-Datei" })).toBeVisible();
    await file.setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("xx") });
    await expect(page.getByRole("alert").filter({ hasText: "Fotos" })).toBeVisible();
    await file.setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 kaputt") });
    await expect(page.getByRole("alert").filter({ hasText: "lässt sich nicht öffnen" })).toBeVisible();
  });
});

test.describe("PDF", () => {
  let api: FakeApi;
  let reply: (n: number) => FakeReply;
  test.beforeAll(async () => {
    api = await fakeAnthropic((_b, n) => reply(n), 3299);
  });
  test.afterAll(() => api.close());

  const ev = (p: string, d: number) => ({ p: [p], d, gebunden: [] });
  const measure = (rh: ReturnType<typeof ev>[], taktart: string | null = null) => ({
    taktart, rechts: [rh], links: [[ev("C3", 4)]], schluesselRechts: null, schluesselLinks: null, klammer: null, zeichen: [], akkorde: [],
  });
  const full = [ev("C5", 2), ev("E5", 2)];
  const answer = {
    akkordschreibweise: "deutsch",
    tempo: 90,
    systeme: [
      { lesbar: true, vorzeichen: 0, takte: [measure(full, "4/4"), measure(full)] },
      { lesbar: false, vorzeichen: 0, takte: [measure([ev("G5", 2), ev("A5", 1)]), measure(full)] },
    ],
  };

  /** Leeres Notenblatt mit zwei Klaviersystemen */
  async function sheet(page: Page, pages = 1) {
    const lines = [100, 200, 420, 520].flatMap((y) => [0, 1, 2, 3, 4].map((k) => `<path d="M60 ${y + k * 9}H734" stroke="#000" stroke-width="1"/>`)).join("");
    const svg = `<svg width="794" height="1120" style="display:block">${lines}<path d="M60 100V236M60 420V556" stroke="#000" stroke-width="2"/></svg>`;
    const p = await page.context().newPage();
    await p.setContent(`<style>@page{size:794px 1123px;margin:0}body{margin:0}</style>${svg.repeat(pages)}`);
    const pdf = await p.pdf({ width: "794px", height: "1123px", printBackground: true });
    await p.close();
    return pdf;
  }

  test("lesen, prüfen, korrigieren", async ({ page }) => {
    await login(page);
    reply = () => ({ json: answer });
    const pdf = await sheet(page);
    await page.goto("/songs/neu");
    await page.getByLabel("Notendatei").setInputFiles({ name: "blatt.pdf", mimeType: "application/pdf", buffer: pdf });
    await expect(page.getByText("1 Seite, Lesen kostet etwa 0,13 $")).toBeVisible();
    await page.getByLabel("Titel").fill("Aus PDF");
    await page.getByRole("button", { name: "Noten lesen und speichern" }).click();
    await expect(page).toHaveURL(/\/pruefen$/, { timeout: 20_000 });
    await ready(page);
    const sent = api.requests.at(-1)!.body.messages[0].content;
    expect(sent.filter((c: { type: string }) => c.type === "image")).toHaveLength(2);

    await expect(page.getByAltText("Original, Seite 1, Zeile 1")).toBeVisible();
    await expect(page.getByText("Schlecht lesbar im Original: Takt 3–4")).toBeVisible();
    await page.getByRole("button", { name: "1 Takt ansehen" }).click();
    await expect(page.getByAltText("Original, Seite 1, Zeile 2")).toBeVisible();
    await expect(page.getByText("Die Notenwerte gehen nicht auf")).toBeVisible();

    // Zweite Note in Takt 3 antippen, auf Halbe verlängern und einen Halbton höher setzen
    const head = page.locator('#osmd-m2-0').locator(".vf-stavenote").nth(1).locator(".vf-notehead").first();
    const b = (await head.boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.locator(".review-info")).toContainText("A");
    await expect(page.getByRole("button", { name: "Viertel", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Halbe" }).click();
    await expect(page.getByText("Alle Takte gehen auf")).toBeVisible();
    const stored = page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok());
    await page.getByRole("button", { name: "Tiefer" }).click();
    await expect(page.locator(".review-info")).toContainText("Gis");
    await stored;

    await page.reload();
    await ready(page);
    await expect(page.getByText("Alle Takte gehen auf")).toBeVisible();
    await page.getByRole("link", { name: "Fertig" }).click();
    await expect(page.locator(".tempo-value")).toContainText("90 BPM");
  });

  test("nach einem Fehler werden fertige Seiten nicht noch einmal gelesen", async ({ page }) => {
    await login(page);
    const from = api.requests.length;
    reply = (n) => (n === from + 1 ? { status: 401, error: { type: "authentication_error", message: "nein" } } : { json: answer });
    const pdf = await sheet(page, 2);
    await page.goto("/songs/neu");
    await page.getByLabel("Notendatei").setInputFiles({ name: "zwei.pdf", mimeType: "application/pdf", buffer: pdf });
    await expect(page.getByText(/^2 Seiten/)).toBeVisible();
    await page.getByLabel("Titel").fill("Zwei Seiten");
    await page.getByRole("button", { name: "Noten lesen und speichern" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Schlüssel" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Erneut versuchen" }).click();
    await expect(page).toHaveURL(/\/pruefen$/, { timeout: 20_000 });
    await ready(page);
    await expect(page.locator(".score")).toHaveAttribute("data-measures", "8");
    expect(api.requests.length - from).toBe(3);
  });

  test("wer die Seite verlässt, zahlt nicht für weitere Seiten", async ({ page }) => {
    await login(page);
    const from = api.requests.length;
    reply = () => ({ json: answer });
    const pdf = await sheet(page, 6);
    await page.goto("/songs/neu");
    await page.getByLabel("Notendatei").setInputFiles({ name: "sechs.pdf", mimeType: "application/pdf", buffer: pdf });
    await page.getByLabel("Titel").fill("Abgebrochen");
    // Antworten bremsen, damit das Verlassen mitten ins Lesen fällt
    await page.route("**/api/songs/recognize", async (r) => {
      await new Promise((ok) => setTimeout(ok, 700));
      await r.continue().catch(() => {});
    });
    await page.getByRole("button", { name: "Noten lesen und speichern" }).click();
    await expect(page.getByText("1 von 6 Seiten fertig")).toBeVisible();
    await page.getByRole("link", { name: "Zurück zu den Songs" }).click();
    await expect(page.getByRole("heading", { name: "Songs" })).toBeVisible();
    await page.waitForTimeout(3000);
    expect(api.requests.length - from).toBeLessThanOrEqual(4);
    await expect(page).toHaveURL(/\/songs$/);
    await expect(page.getByText("Abgebrochen")).toHaveCount(0);
  });
});
