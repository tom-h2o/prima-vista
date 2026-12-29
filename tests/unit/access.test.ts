import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ROUTES = {
  "/api/rounds": () => import("@/app/api/rounds/route"),
  "/api/settings": () => import("@/app/api/settings/route"),
  "/api/song-runs": () => import("@/app/api/song-runs/route"),
  "/api/state": () => import("@/app/api/state/route"),
  "/api/stats": () => import("@/app/api/stats/route"),
  "/api/songs": () => import("@/app/api/songs/route"),
  "/api/songs/1": () => import("@/app/api/songs/[id]/route"),
  "/api/songs/1/file": () => import("@/app/api/songs/[id]/file/route"),
  "/api/songs/recognize": () => import("@/app/api/songs/recognize/route"),
  "/api/songs/upload": () => import("@/app/api/songs/upload/route"),
  "/api/me": () => import("@/app/api/me/route"),
};
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Handler = (r: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const ORIGIN = "http://localhost:3000";

let pforte: Server;
let sign: (apps: object) => Promise<string>;
beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwks = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: "t", alg: "ES256", use: "sig" }] });
  pforte = createServer((_q, res) => res.setHeader("content-type", "application/json").end(jwks));
  await new Promise<void>((ok) => pforte.listen(0, ok));
  const issuer = `http://localhost:${(pforte.address() as AddressInfo).port}`;
  process.env.PFORTE_URL = issuer;
  sign = (apps) =>
    new SignJWT({ name: "Test", apps }).setProtectedHeader({ alg: "ES256", kid: "t" }).setIssuer(issuer).setAudience("040labs").setSubject("u1").setIssuedAt().setExpirationTime("1h").sign(privateKey);
});
afterAll(() => {
  delete process.env.PFORTE_URL;
  pforte.close();
});
beforeEach(() => {
  vi.stubEnv("PGLITE_DIR", "memory");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function call(path: keyof typeof ROUTES, method: string, { token, origin = ORIGIN }: { token?: string; origin?: string | null } = {}) {
  const handler = ((await ROUTES[path]()) as unknown as Record<string, Handler>)[method];
  const headers = new Headers();
  if (token) headers.set("cookie", `040labs_token=${token}`);
  if (origin) headers.set("origin", origin);
  const res = await handler(new Request(ORIGIN + path, { method, headers, body: ["GET", "DELETE"].includes(method) ? undefined : "null" }), { params: Promise.resolve({ id: "1" }) });
  return { status: res.status, body: (await res.json().catch(() => null)) as { error?: string } | null };
}
async function everyRoute() {
  const all: [keyof typeof ROUTES, string][] = [];
  for (const [path, load] of Object.entries(ROUTES)) for (const m of METHODS) if (m in (await load())) all.push([path as keyof typeof ROUTES, m]);
  return all;
}

describe("Zugang über die Pforte", () => {
  it("kennt jede Schnittstelle der App", async () => {
    const { globSync } = await import("node:fs");
    expect(globSync("src/app/api/**/route.ts")).toHaveLength(Object.keys(ROUTES).length);
    expect(await everyRoute()).toHaveLength(16);
  });
  it("gibt ohne Anmeldung nichts heraus", async () => {
    for (const [path, method] of await everyRoute()) expect([path, method, await call(path, method)]).toMatchObject([path, method, { status: 401, body: { error: "no_token" } }]);
  });
  it("lässt nur Admins hinein", async () => {
    for (const apps of [{}, { "prima-vista": "user" }, { eselsohr: "admin" }]) {
      const token = await sign(apps);
      for (const [path, method] of await everyRoute()) {
        if (path === "/api/me") continue;
        expect([path, method, await call(path, method, { token })]).toMatchObject([path, method, { status: 403, body: { error: "no_access" } }]);
      }
    }
  });
  it("lehnt Schreiben von fremden Seiten ab", async () => {
    const token = await sign({ "prima-vista": "admin" });
    for (const [path, method] of await everyRoute()) {
      if (method === "GET") continue;
      for (const origin of [null, "https://eselsohr.040labs.de"]) expect([path, method, await call(path, method, { token, origin })]).toMatchObject([path, method, { status: 403, body: { error: "origin" } }]);
    }
  });
  it("arbeitet mit Anmeldung normal", async () => {
    const token = await sign({ "prima-vista": "admin" });
    for (const [path, method] of await everyRoute()) expect([200, 400, 404], `${method} ${path}`).toContain((await call(path, method, { token })).status);
    expect((await call("/api/state", "GET", { token })).status).toBe(200);
    expect((await call("/api/me", "GET", { token })).body).toMatchObject({ user: { id: "u1", role: "admin" } });
  });
});

describe("Testnutzer", () => {
  const REAL = "postgres://u:p@ep-echt-pooler.eu.neon.tech/app?sslmode=require";
  beforeEach(() => {
    vi.stubEnv("PFORTE_TEST_USER", '{"id":"dev","name":"Test","role":"admin"}');
    vi.stubEnv("DATABASE_URL", REAL);
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
  });
  const refused = async () => {
    for (const p of ["/api/me", "/api/state"] as const) expect(await call(p, "GET")).toMatchObject({ status: 500, body: { error: "misconfigured" } });
  };
  it("kommt ohne eigene Testdatenbank nicht hinein", refused);
  it("kommt nicht an die echte Datenbank, auch nicht über deren zweite Adresse", async () => {
    vi.stubEnv("TEST_DATABASE_URL", "postgres://x:y@ep-echt.eu.neon.tech/app");
    await refused();
  });
  it("arbeitet nur mit der Testdatenbank", async () => {
    const { databaseUrl } = await import("@/lib/server/access");
    vi.stubEnv("TEST_DATABASE_URL", "postgres://u:p@ep-echt.eu.neon.tech/vorschau");
    expect((await call("/api/me", "GET")).status).toBe(200);
    expect(databaseUrl()).toContain("/vorschau");
    vi.stubEnv("TEST_DATABASE_URL", "");
    expect(databaseUrl()).toBeFalsy();
    vi.stubEnv("PFORTE_TEST_USER", "");
    expect(databaseUrl()).toBe(REAL);
  });
  it("löscht nichts aus dem gemeinsamen Dateispeicher", async () => {
    const del = vi.fn();
    vi.doMock("@vercel/blob", () => ({ del }));
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "x");
    const { removeFile } = await import("@/lib/server/files");
    await removeFile("songs/a.pdf");
    expect(del).not.toHaveBeenCalled();
    vi.stubEnv("PFORTE_TEST_USER", "");
    await removeFile("songs/a.pdf");
    expect(del).toHaveBeenCalledOnce();
  });
});
