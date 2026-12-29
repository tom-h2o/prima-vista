import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { isFileKey, MAX_FILE_BYTES, saveLocal, storageMode } from "@/lib/server/files";
import { discardUpload } from "@/lib/server/songs";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Vercel Blob: Der Browser lädt direkt hoch und holt sich hier nur die Erlaubnis für genau diese Datei. */
export const POST = guarded(async (request: Request) => {
  if (storageMode() !== "blob") return bad("Es ist kein Blob-Speicher eingerichtet.");
  const body = (await request.json().catch(() => null)) as HandleUploadPresignedBody | null;
  // Rückmeldungen nach dem Hochladen („blob.upload-completed“) nutzt die App nicht
  if (body?.type !== "blob.generate-presigned-url") return bad("Ungültig");
  try {
    return NextResponse.json(
      await handleUploadPresigned({
        request,
        body,
        // Prüft nur Rückmeldungen, die oben schon abgelehnt sind. Die Bibliothek bricht ohne Wert trotzdem ab,
        // und Vercel setzt BLOB_WEBHOOK_PUBLIC_KEY nicht bei jeder Verbindung.
        webhookPublicKey: "unbenutzt",
        getSignedToken: async (pathname) => {
          if (!isFileKey(pathname)) throw new Error("Ungültiger Dateiname");
          const token = await issueSignedToken({
            pathname,
            operations: ["put"],
            allowedContentTypes: ["application/pdf"],
            maximumSizeInBytes: MAX_FILE_BYTES,
            validUntil: Date.now() + 10 * 60_000,
          });
          return { token };
        },
      }),
    );
  } catch (e) {
    console.error("Hochladen:", e);
    return bad("Das Hochladen wurde nicht erlaubt. Bitte den Blob-Speicher prüfen.");
  }
});

/** Lokal ohne Blob-Speicher: Datei direkt ablegen */
export const PUT = guarded(async (request: Request) => {
  if (storageMode() !== "local") return bad("Hier nicht möglich");
  const key = new URL(request.url).searchParams.get("key");
  if (!isFileKey(key)) return bad("Ungültiger Dateiname");
  const data = new Uint8Array(await request.arrayBuffer());
  if (!data.length || data.length > MAX_FILE_BYTES) return bad("Die Datei ist zu groß.");
  await saveLocal(key, data);
  return NextResponse.json({ ok: true });
});

export const DELETE = guarded(async (request: Request) => {
  const key = new URL(request.url).searchParams.get("key");
  if (!isFileKey(key)) return bad("Ungültiger Dateiname");
  return NextResponse.json({ ok: await discardUpload(key) });
});
