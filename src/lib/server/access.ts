import "server-only";
import { authenticate, createMeHandler, type AuthResult } from "pforte-auth/server";

// Zugang über die Pforte (login.040labs.de). Alle Daten gehören zu einem gemeinsamen Stand,
// darum kommen nur Admins hinein.

const APP = "prima-vista";
const NO_STORE = { "Cache-Control": "no-store" };

/** Der Testnutzer der Vorschau arbeitet nur mit der Testdatenbank, nie mit der echten. */
export function databaseUrl(): string | undefined {
  return process.env.PFORTE_TEST_USER ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
}

/** Server und Datenbankname; Neon hat je Datenbank eine zweite Adresse mit „-pooler“ */
const place = (url: string) => {
  const u = URL.parse(url);
  return u && u.hostname.replace("-pooler.", ".") + u.pathname;
};

function testUserForbidden(): boolean {
  const { PFORTE_TEST_USER, TEST_DATABASE_URL: test, DATABASE_URL: real, VERCEL } = process.env;
  if (!PFORTE_TEST_USER) return false;
  // Ohne Vercel und ohne Testdatenbank speichert die App in einem lokalen Ordner
  if (!test) return Boolean(VERCEL);
  return !place(test) || (Boolean(real) && place(test) === place(real!));
}

async function checkAccess(request: Request): Promise<AuthResult> {
  if (testUserForbidden()) return { ok: false, status: 500, error: "misconfigured" };
  const access = await authenticate(request, { app: APP });
  return access.ok && access.user.role !== "admin" ? { ok: false, status: 403, error: "no_access" } : access;
}

/** Gehört um jede Schnittstelle der App: prüft Zugang und Herkunft, bevor irgendetwas geschieht. */
export function guarded<A extends unknown[]>(handler: (request: Request, ...args: A) => Response | Promise<Response>) {
  return async (request: Request, ...args: A): Promise<Response> => {
    const access = await checkAccess(request);
    return access.ok ? handler(request, ...args) : Response.json({ error: access.error }, { status: access.status, headers: NO_STORE });
  };
}

const me = createMeHandler({ app: APP });
/** Sagt dem Browser, wer angemeldet ist */
export async function whoAmI(request: Request): Promise<Response> {
  return testUserForbidden() ? Response.json({ error: "misconfigured", pforteUrl: null }, { status: 500, headers: NO_STORE }) : me.fetch(request);
}
