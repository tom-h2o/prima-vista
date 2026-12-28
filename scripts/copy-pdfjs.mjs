// Legt die Hilfsdateien von pdf.js (Worker, Bilddecoder, Standardschriften) in public/ ab.
import { cpSync, mkdirSync, rmSync } from "node:fs";

const from = "node_modules/pdfjs-dist";
const to = "public/pdfjs";
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(`${from}/legacy/build/pdf.worker.min.mjs`, `${to}/pdf.worker.min.mjs`);
cpSync(`${from}/wasm`, `${to}/wasm`, { recursive: true });
cpSync(`${from}/standard_fonts`, `${to}/standard_fonts`, { recursive: true });
