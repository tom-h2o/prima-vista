import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { attrs, bar, doc } from "../unit/songs/fixture";
import { login } from "./helpers";
import { addXml, ready } from "./songHelpers";

/** Text je Seite, gelesen mit pdf.js. Unlesbar kleiner Text zählt als Fehler. */
async function readPdf(data: Uint8Array): Promise<string[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(data), standardFontDataUrl: "public/pdfjs/standard_fonts/", verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const { items } = await (await pdf.getPage(i)).getTextContent();
    for (const t of items) if ("str" in t && t.str.trim()) expect(t.height, `Schriftgröße von „${t.str}“`).toBeGreaterThan(5);
    pages.push(items.map((t) => ("str" in t ? t.str : "")).join(" "));
  }
  return pages;
}
const openExport = (page: Page) => page.getByRole("button", { name: "Noten exportieren" }).click();
async function download(page: Page, name: string) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: `${name} exportieren`, exact: true }).click()]);
  return { name: file.suggestedFilename(), data: await readFile((await file.path())!) };
}

test("Export als MusicXML und PDF", async ({ page }) => {
  await login(page);
  const mark = (sign: string) => `<direction placement="above"><direction-type>${sign}</direction-type><staff>1</staff></direction>`;
  const long = doc([attrs({ fifths: 2 }) + bar("C", '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>90</per-minute></metronome></direction-type><sound tempo="90"/></direction><harmony><root><root-step>B</root-step></root><kind text="m7">minor-seventh</kind></harmony>'), bar("D", mark("<segno/>")), ...Array.from({ length: 76 }, () => bar("D")), bar("E") + mark("<words>D.S. al Coda</words>"), bar("F", mark("<coda/>"))]);
  await addXml(page, "Grün: ein Lied", long);
  await openExport(page);
  await expect(page.getByText("Original-PDF")).toHaveCount(0); // gibt es nur bei hochgeladenen PDFs

  const xml = await download(page, "MusicXML");
  expect(xml.name).toBe("Grün ein Lied.musicxml");
  expect(xml.data.toString("utf8")).toContain("<work-title>Grün: ein Lied</work-title>");

  const pdf = await download(page, "PDF");
  expect(pdf.name).toBe("Grün ein Lied.pdf");
  const pages = await readPdf(pdf.data);
  expect(pages.length).toBeGreaterThan(1);
  expect(pages[0]).toContain("Grün: ein Lied");
  expect(pages[0]).toContain("Hm7");
  expect(pages[0]).toMatch(/=\s*90/);
  expect(pages.at(-1)).toMatch(/D\.S\./);
  expect(pages.at(-1)).toContain(`${pages.length} / ${pages.length}`);

  // Die exportierte Datei lässt sich wieder hochladen
  await addXml(page, "Zweite Runde", xml.data.toString("utf8"));
  await expect(page.locator(".score")).toHaveAttribute("data-measures", "80");
});

test("auf dem Handy öffnet sich das Teilen-Menü, notfalls nach einem zweiten Tipp", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, locale: "de-DE" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { shared: string[]; refuse: boolean };
    w.shared = [];
    w.refuse = true;
    navigator.canShare = () => true;
    navigator.share = async (d) => {
      if (w.refuse) {
        w.refuse = false;
        throw new DOMException("Tipp zu lange her", "NotAllowedError");
      }
      w.shared.push(d!.files![0].name);
    };
  });
  await login(page);
  await addXml(page, "Handylied");
  await openExport(page);
  await page.getByRole("button", { name: "PDF exportieren", exact: true }).click();
  await page.getByRole("button", { name: "PDF sichern" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(["Handylied.pdf"]);
  await expect(page.getByRole("button", { name: "PDF exportieren", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Schließen" }).click();
  await ready(page);
  await context.close();
});

test("ohne Netz bleibt der Dialog offen und sagt, woran es liegt", async ({ page }) => {
  await login(page);
  await addXml(page, "Netzlied");
  await openExport(page);
  await page.route("**/standard_fonts/**", (r) => r.abort());
  await page.getByRole("button", { name: "PDF exportieren", exact: true }).click();
  await expect(page.getByText("Das PDF konnte nicht erstellt werden")).toBeVisible();
  await page.unroute("**/standard_fonts/**");
  expect((await download(page, "PDF")).name).toBe("Netzlied.pdf");
});
