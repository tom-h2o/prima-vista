import { expect, type Page } from "@playwright/test";
import { attrs, bar, doc } from "../unit/songs/fixture";

const tempo = '<direction><sound tempo="120"/></direction>';
const chord = '<harmony><root><root-step>B</root-step></root><kind text="m7">minor-seventh</kind></harmony>';
/** Acht eigene Takte */
export const melody = doc([attrs() + tempo + bar("C", chord), bar("D"), bar("E"), bar("F"), bar("G"), bar("A"), bar("B"), bar("C")]);

export const ready = (page: Page) => expect(page.locator(".score[data-ready]")).toBeVisible();
export const marker = (page: Page) => page.getByTestId("marke");

export async function addXml(page: Page, title: string, xml = melody) {
  await page.goto("/songs/neu");
  await page.getByLabel("Notendatei").setInputFiles({ name: "lied.musicxml", mimeType: "application/xml", buffer: Buffer.from(xml) });
  await expect(page.getByText("MusicXML, wird direkt übernommen")).toBeVisible();
  await page.getByLabel("Titel").fill(title);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page).toHaveURL(/\/songs\/\d+$/);
  await ready(page);
}

/** Tippt die Mitte eines Taktes an (Nummer ab 1). */
export async function tapBar(page: Page, n: number) {
  const r = (await page.locator(`#osmd-m${n - 1}-0`).boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
}
