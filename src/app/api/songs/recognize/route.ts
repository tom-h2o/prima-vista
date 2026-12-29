import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { recognizePage, RecognitionError, type Hint, type SystemImage } from "@/lib/server/recognize";

export const maxDuration = 300;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export const POST = guarded(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const images: SystemImage[] = isObj(body) && Array.isArray(body.images)
    ? body.images.filter(isObj).filter((i) => typeof i.data === "string" && /^[A-Za-z0-9+/=]+$/.test(i.data)).map((i) => ({ data: i.data as string, staves: Math.max(0, Math.min(9, Number(i.staves) || 0)) }))
    : [];
  if (!images.length || images.length > 20) return NextResponse.json({ error: "Keine Notenbilder erhalten" }, { status: 400 });
  const h = isObj(body) && isObj(body.hint) ? body.hint : {};
  const hint: Hint = {
    taktart: typeof h.taktart === "string" && /^\d{1,2}\/\d{1,2}$/.test(h.taktart) ? h.taktart : null,
    vorzeichen: Number.isInteger(h.vorzeichen) ? (h.vorzeichen as number) : null,
  };

  // Eine Seite dauert bis zu einer Minute oder länger. Leerzeichen zwischendurch halten die Verbindung
  // offen (Safari bricht sonst nach 60 s ab), am Ende folgt das JSON.
  const enc = new TextEncoder();
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      timer = setInterval(() => ctrl.enqueue(enc.encode(" ")), 5000);
      let out: unknown;
      try {
        out = { page: await recognizePage(images, hint) };
      } catch (e) {
        out = { error: e instanceof RecognitionError ? e.message : "Die Erkennung ist fehlgeschlagen." };
      }
      clearInterval(timer);
      try {
        ctrl.enqueue(enc.encode(JSON.stringify(out)));
        ctrl.close();
      } catch {
        /* Der Browser hat inzwischen abgebrochen */
      }
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
});
