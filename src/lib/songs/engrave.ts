// Setzt die Noten auf A4-Seiten und schreibt sie als PDF. Läuft im Browser und wird erst beim Exportieren geladen.
import { jsPDF } from "jspdf";
import { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import "svg2pdf.js";
import { displayXml } from "./chords";
import { exportXml, type Names } from "./export";
import { parseXml } from "./xml";

const A4 = { width: 210, height: 297 };
/** Breite der Zeichenfläche in Pixeln. Sie bestimmt die Größe der Noten auf dem Papier: ein Notensystem wird 6,5 mm hoch. */
const WIDTH = 1290;
const FONT = "Liberation Sans";
const CUTS = [
  { file: "Regular", style: "normal", weight: "normal" },
  { file: "Bold", style: "normal", weight: "bold" },
  { file: "Italic", style: "italic", weight: "normal" },
  { file: "BoldItalic", style: "italic", weight: "bold" },
] as const;

async function loadFont(pdf: jsPDF) {
  await Promise.all(
    CUTS.map(async ({ file, style, weight }) => {
      const name = `LiberationSans-${file}.ttf`;
      const res = await fetch(`/pdfjs/standard_fonts/${name}`);
      if (!res.ok) throw new Error(`Schrift fehlt: ${name}`);
      const bytes = await res.arrayBuffer();
      let binary = "";
      for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
      pdf.addFileToVFS(name, binary);
      pdf.addFont(name, FONT, style, weight);
      // Auch dem Browser geben, sonst misst er die Texte in einer anderen Schrift aus
      document.fonts.add(await new FontFace(FONT, bytes, { style, weight }).load());
    }),
  );
}

/** svg2pdf versteht keine Schriftgrößen in pt und schreibt solche Texte unsichtbar klein (Tempo, D.S., Coda). */
function sizesInPixels(svg: SVGElement) {
  for (const t of svg.querySelectorAll('[font-size$="pt"]')) t.setAttribute("font-size", `${(parseFloat(t.getAttribute("font-size")!) * 4) / 3}px`);
}

export async function scorePdf(doc: Document, names: Names): Promise<Blob> {
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  await loadFont(pdf);
  const paper = document.createElement("div");
  paper.style.cssText = `position:absolute;left:-99999px;top:0;width:${WIDTH}px;visibility:hidden`;
  document.body.append(paper);
  try {
    const osmd = new OpenSheetMusicDisplay(paper, {
      backend: "svg",
      autoResize: false,
      disableCursor: true,
      pageFormat: "A4_P",
      autoBeam: doc.getElementsByTagName("beam").length === 0,
      drawCredits: false,
      drawTitle: true,
      drawComposer: true,
      drawPartNames: false,
      drawPartAbbreviations: false,
      drawLyrics: false,
      drawMeasureNumbers: true,
      autoGenerateMultipleRestMeasuresFromRestMeasures: false,
      newSystemFromXML: false,
      newPageFromXML: false,
    });
    osmd.EngravingRules.DefaultFontFamily = osmd.EngravingRules.VexFlowTextFontFamily = FONT;
    await osmd.load(displayXml(parseXml(exportXml(doc, names))));
    osmd.render();
    const pages = Array.from(paper.querySelectorAll("svg"));
    if (!pages.length) throw new Error("Keine Seiten gezeichnet");
    for (const [i, svg] of pages.entries()) {
      if (i) pdf.addPage("a4", "portrait");
      sizesInPixels(svg);
      await pdf.svg(svg, { x: 0, y: 0, ...A4 });
      if (pages.length > 1) pdf.setFont(FONT, "normal").setFontSize(9).text(`${i + 1} / ${pages.length}`, A4.width / 2, A4.height - 8, { align: "center" });
    }
    pdf.setProperties({ title: names.title, author: names.composer });
    osmd.destroy();
    return pdf.output("blob");
  } finally {
    paper.remove();
  }
}
