import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { PAGE_SCHEMA, readPageResult, type PageResult } from "../songs/transcript";

/** Fehler mit einer Meldung, die so angezeigt werden kann. */
export class RecognitionError extends Error {}

export interface SystemImage {
  /** JPEG, base64 */
  data: string;
  /** Notenzeilen im System; 0 = ganze Seite */
  staves: number;
}
export interface Hint {
  taktart: string | null;
  vorzeichen: number | null;
}

export const missingConfig = () => ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL"].filter((k) => !process.env[k]);

const PROMPT = `Du überträgst gedruckte Klaviernoten Takt für Takt in Daten. Jedes Bild zeigt ein Notensystem, von oben nach unten auf der Seite. Am Bildrand können Reste des Nachbarsystems zu sehen sein, die gehören nicht dazu.

Für jedes System:
- lesbar: false, wenn das Bild so unscharf, blass oder verdeckt ist, dass du Noten raten musst.
- vorzeichen: Tonart am Zeilenanfang als Zahl, Kreuze positiv, Be negativ (G-Dur 1, F-Dur -1).
- takte: jeder Takt des Systems in Reihenfolge, auch Takte nur mit Pausen. Erfinde keine Takte und lass keinen aus. Zeigt das Bild keine Noten, ist die Liste leer.

Für jeden Takt:
- taktart: nur wenn an diesem Takt eine Taktart gedruckt steht, z. B. "4/4" (C ist 4/4, durchgestrichenes C ist 2/2), sonst null.
- rechts, links: die Stimmen der oberen und unteren Zeile des Klaviers. Meist eine Stimme je Hand. Nur wenn in einer Zeile zwei Stimmen mit verschiedenen Rhythmen gleichzeitig laufen (Hälse nach oben und unten), gibst du zwei Listen an. Jede Stimme füllt den ganzen Takt, fehlende Zeit ist eine Pause. Nur ein Auftakt oder ein geteilter Takt ist kürzer.
- Ereignis: p = klingende Tonhöhen mit englischen Namen (C4 = c', B = deutsches H, Be als "b", Kreuz als "#", z. B. "Bb3", "F#5"), alle Töne eines Akkords zusammen, [] = Pause. Rechne die Vorzeichen der Tonart ein, ebenso Vorzeichen im Takt, die bis zum Taktende für dieselbe Tonhöhe gelten, Auflösungszeichen, den aktuellen Schlüssel und Oktavierungen (8va).
- d = Dauer in Vierteln: Ganze 4, Halbe 2, Viertel 1, Achtel 0.5, Sechzehntel 0.25, punktiert das Anderthalbfache. Achteltriole je 0.3333, Vierteltriole je 0.6667.
- gebunden: die Töne aus p, die mit einem Haltebogen an denselben Ton danach gebunden sind. Bindebögen zwischen verschiedenen Tonhöhen zählen nicht. Bei Akkorden nur die wirklich gebundenen Töne.
- Verzierungen und kleine Vorschlagsnoten lässt du weg.
- schluesselRechts, schluesselLinks: "G" oder "F" für den Schlüssel, der in diesem Takt gilt, wenn er im Takt neu gedruckt ist oder der Takt am Zeilenanfang steht, sonst null.
- klammer: Nummer der Wiederholungsklammer (1 oder 2) über dem Takt, bei jedem Takt unter der Klammer, sonst null.
- zeichen: Wiederholungsstriche, Segno, Coda-Zeichen, "To Coda", "Fine", "D.S." und "D.C." mit Zusatz, Fermate. ort sagt, ob es am Anfang oder Ende des Taktes steht. Der Beginn eines Coda-Teils ist "coda" am Anfang.
- akkorde: Akkordsymbole über den Noten. t = Text genau wie gedruckt, z. B. "Hm7" oder "A/Gis". beat = Einsatz in Vierteln ab Taktanfang, abgelesen an der Note oder Pause, über der es steht.

Für die Seite:
- akkordschreibweise: "deutsch", wenn H für den Ton unter C steht, "englisch", wenn dafür B steht.
- tempo: gedruckte Tempoangabe, umgerechnet in Viertel pro Minute, sonst null.

Zähle bei jeder Stimme nach, ob die Dauern zusammen den Takt ergeben, und sieh bei Abweichungen noch einmal hin. Liedtext, Fingersätze und Überschriften gehören nicht ins Ergebnis.`;

function describe(err: unknown): RecognitionError {
  if (err instanceof RecognitionError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  console.error("PDF-Erkennung:", msg);
  if (/usage limit|credit balance|billing/i.test(msg)) return new RecognitionError("Das Monatslimit oder Guthaben für die Erkennung ist aufgebraucht.");
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
    return new RecognitionError("Der API-Schlüssel wird nicht angenommen. Bitte ANTHROPIC_API_KEY prüfen.");
  if (err instanceof Anthropic.NotFoundError) return new RecognitionError("Das eingestellte Modell gibt es nicht. Bitte ANTHROPIC_MODEL prüfen.");
  if (err instanceof Anthropic.RateLimitError) return new RecognitionError("Gerade sind zu viele Anfragen unterwegs. Bitte in einer Minute noch einmal versuchen.");
  if (err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.InternalServerError)
    return new RecognitionError("Die Erkennung ist gerade nicht erreichbar. Bitte noch einmal versuchen.");
  return new RecognitionError("Die Erkennung dieser Seite ist fehlgeschlagen. Bitte noch einmal versuchen.");
}

async function ask(client: Anthropic, model: string, images: SystemImage[], hint: Hint): Promise<PageResult | null> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = images.flatMap((img, i) => [
    {
      type: "text" as const,
      text:
        img.staves === 0
          ? "Ganze Seite: Gib alle Notensysteme der Seite einzeln zurück."
          : `System ${i + 1}${img.staves > 2 ? " (die oberste Zeile ist Gesang: nur die unteren zwei Zeilen übertragen, Akkorde aber mitnehmen)" : img.staves === 1 ? " (eine einzelne Zeile: als rechts übertragen)" : ""}:`,
    },
    { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: img.data } },
  ]);
  const known = [hint.taktart && `Taktart zu Beginn des Stücks: ${hint.taktart}`, hint.vorzeichen !== null && `Tonart zu Beginn: ${hint.vorzeichen}`].filter(Boolean);
  content.push({ type: "text", text: `${known.length ? `${known.join(". ")}. Sie kann sich inzwischen geändert haben.\n` : ""}Übertrage diese ${images[0].staves === 0 ? "Seite" : `${images.length} Systeme, eines je Bild`}.` });

  const stream = client.beta.messages.stream({
    model,
    max_tokens: 64_000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: PROMPT,
    output_config: { effort: "medium", format: { type: "json_schema", schema: PAGE_SCHEMA } },
    messages: [{ role: "user", content }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "schema_enforcement_failed") return null;
  if (msg.stop_reason === "max_tokens") throw new RecognitionError("Auf dieser Seite stehen zu viele Noten für einen Durchgang.");
  if (msg.stop_reason === "refusal") throw new RecognitionError("Die Erkennung hat diese Seite abgelehnt.");
  const text = msg.content.filter((b) => b.type === "text").at(-1)?.text;
  if (!text) return null;
  try {
    return readPageResult(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Liest die Notensysteme einer Seite. */
export async function recognizePage(images: SystemImage[], hint: Hint): Promise<PageResult> {
  const missing = missingConfig();
  if (missing.length) throw new RecognitionError(`Die PDF-Erkennung ist noch nicht eingerichtet. Es fehlt: ${missing.join(", ")}`);
  const client = new Anthropic();
  let last: PageResult | null = null;
  try {
    for (let i = 0; i < 2; i++) {
      const r = await ask(client, process.env.ANTHROPIC_MODEL!, images, hint);
      // Fehlt ein System, wären Takte verloren und die Prüfansicht zeigte die falsche Zeile
      if (r && (images[0].staves === 0 || r.systeme.length === images.length)) return r;
      // Lieber mit Vermerk weitergeben als eine bezahlte Seite wegwerfen
      last = r ? { ...r, unvollstaendig: true } : last;
    }
  } catch (e) {
    if (!last) throw describe(e);
  }
  if (last) return last;
  throw new RecognitionError("Die Erkennung dieser Seite ist fehlgeschlagen. Bitte noch einmal versuchen.");
}
