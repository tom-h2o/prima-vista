import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recognizePage, RecognitionError } from "@/lib/server/recognize";
import { fakeAnthropic, type FakeApi, type FakeReply } from "../../fake-anthropic";

const good = {
  akkordschreibweise: "deutsch",
  tempo: 90,
  systeme: [{ lesbar: true, vorzeichen: 1, takte: [{ taktart: "4/4", rechts: [[{ p: ["C5"], d: 4, gebunden: [] }]], links: [], schluesselRechts: null, schluesselLinks: null, klammer: null, zeichen: [], akkorde: [] }] }],
};
const images = [{ data: "aGFsbG8=", staves: 2 }, { data: "d2VsdA==", staves: 3 }];
const hint = { taktart: "4/4", vorzeichen: 1 };
let api: FakeApi;
const start = async (f: (n: number) => FakeReply) => {
  api = await fakeAnthropic((_b, n) => f(n));
  process.env.ANTHROPIC_BASE_URL = api.url;
};
const failure = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);

describe("PDF-Erkennung", () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = "test";
    process.env.ANTHROPIC_MODEL = "test-modell";
  });
  afterEach(() => api?.close());

  it("schickt die Notensysteme einzeln und liest die Antwort", async () => {
    await start(() => ({ json: { ...good, systeme: [good.systeme[0], good.systeme[0]] } }));
    const r = await recognizePage(images, hint);
    expect(r.tempo).toBe(90);
    expect(r.systeme[0].takte[0].rechts[0][0].p).toEqual(["C5"]);
    const { body } = api.requests[0];
    expect(body.model).toBe("test-modell");
    expect(body.messages[0].content.filter((c: any) => c.type === "image").map((c: any) => c.source.data)).toEqual(["aGFsbG8=", "d2VsdA=="]);
    expect(body.output_config.format.type).toBe("json_schema");
    expect(JSON.stringify(body.messages[0].content)).toContain("Gesang");
  });

  it("versucht es noch einmal, wenn die Antwort nicht ins Schema passt", async () => {
    await start((n) => (n ? { json: good } : { text: '{"sys', stop: "schema_enforcement_failed" }));
    expect((await recognizePage(images, hint)).systeme).toHaveLength(1);
    expect(api.requests).toHaveLength(2);
  });

  it("fragt nach, wenn nicht zu jedem Bild ein System zurückkommt", async () => {
    const two = { ...good, systeme: [good.systeme[0], good.systeme[0]] };
    await start((n) => ({ json: n ? two : good }));
    const whole = await recognizePage(images, hint);
    expect(whole.systeme).toHaveLength(2);
    expect(whole.unvollstaendig).toBeUndefined();
    // bleibt es dabei, zählt die letzte Antwort, aber mit Vermerk
    await api.close();
    await start(() => ({ json: good }));
    const partial = await recognizePage(images, hint);
    expect(partial.systeme).toHaveLength(1);
    expect(partial.unvollstaendig).toBe(true);
    expect(api.requests).toHaveLength(2);
  });

  it("nennt den Grund, wenn etwas fehlt oder die API ablehnt", async () => {
    delete process.env.ANTHROPIC_MODEL;
    expect((await failure(recognizePage(images, hint)))?.message).toMatch(/ANTHROPIC_MODEL/);
    process.env.ANTHROPIC_MODEL = "x";
    await start(() => ({ status: 401, error: { type: "authentication_error", message: "invalid x-api-key" } }));
    const e = await failure(recognizePage(images, hint));
    expect(e).toBeInstanceOf(RecognitionError);
    expect(e?.message).toMatch(/Schlüssel/);
    await api.close();
    await start(() => ({ status: 400, error: { type: "invalid_request_error", message: "You have reached your specified API usage limits." } }));
    expect((await failure(recognizePage(images, hint)))?.message).toMatch(/Monatslimit|Guthaben/);
    await api.close();
    await start(() => ({ text: "{", stop: "max_tokens" }));
    expect((await failure(recognizePage(images, hint)))?.message).toMatch(/zu viele Noten/);
  });
});
