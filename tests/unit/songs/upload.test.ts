import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/songs/upload/route";

const KEY = "songs/11111111-2222-4333-8444-555555555555.pdf";
const post = (body: unknown) => POST(new Request("http://localhost/api/songs/upload", { method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify(body) }));
const ask = (pathname: string) => ({ type: "blob.generate-presigned-url", payload: { pathname, multipart: false, clientPayload: null } });

/** Ersatz für die Blob-Schnittstelle, die Upload-Erlaubnisse ausstellt */
let api: Server;
let asked: { url?: string; auth?: string; body: Record<string, unknown> }[];
beforeEach(async () => {
  asked = [];
  api = createServer(async (req, res) => {
    let text = "";
    for await (const c of req) text += c;
    const body = JSON.parse(text);
    asked.push({ url: req.url, auth: req.headers.authorization, body });
    const scope = Buffer.from(JSON.stringify({ storeId: "abc", ...body })).toString("base64url");
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ delegationToken: `${scope}.sig`, clientSigningToken: "geheim", validUntil: body.validUntil }));
  });
  await new Promise<void>((ok) => api.listen(0, "127.0.0.1", ok));
  vi.stubEnv("VERCEL_BLOB_API_URL", `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
  vi.stubEnv("VERCEL_BLOB_RETRIES", "0");
  // So verbindet Vercel den Speicher: nur mit diesem einen Wert
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_abc_test");
  vi.stubEnv("BLOB_WEBHOOK_PUBLIC_KEY", undefined);
  vi.stubEnv("BLOB_STORE_ID", undefined);
  vi.stubEnv("PFORTE_TEST_USER", '{"id":"dev","name":"Test","role":"admin"}');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  return new Promise((ok) => api.close(ok));
});

describe("Upload-Erlaubnis für Vercel Blob", () => {
  it("klappt allein mit BLOB_READ_WRITE_TOKEN und gilt nur für diese PDF-Datei", async () => {
    const res = await post(ask(KEY));
    expect(res.status).toBe(200);
    const { presignedUrlPayload } = await res.json();
    expect(presignedUrlPayload.signature).toBeTruthy();
    expect(asked).toHaveLength(1);
    expect(asked[0].auth).toBe("Bearer vercel_blob_rw_abc_test");
    expect(asked[0].body).toMatchObject({ pathname: KEY, operations: ["put"], allowedContentTypes: ["application/pdf"] });
  });

  it("lehnt fremde Pfade und Rückmeldungen ab, ohne Blob zu fragen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(ask("andere/datei.pdf"))).status).toBe(400);
    expect((await post({ type: "blob.upload-completed", payload: { blob: {} } })).status).toBe(400);
    expect(asked).toHaveLength(0);
  });
});
