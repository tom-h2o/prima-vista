import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Nachgebautes Web Audio, das mitschreibt, was zu hören wäre */
let started: { kind: string; when: number; stopped: number | null }[];
class FakeContext {
  currentTime = 10;
  state = "running";
  destination = {};
  private param = () => ({ value: 0, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  private node = (o: object = {}) => {
    const n = { ...o, connect: (to: unknown) => to, disconnect() {} };
    return n;
  };
  private source = (kind: string) => {
    const entry = { kind, when: -1, stopped: null as number | null };
    return this.node({
      frequency: this.param(), playbackRate: this.param(), buffer: null, type: "",
      start: (t: number) => { entry.when = t; started.push(entry); },
      stop: (t = 0) => void (entry.stopped = t),
    });
  };
  createGain = () => this.node({ gain: this.param() });
  createDynamicsCompressor = () => this.node({ threshold: this.param(), ratio: this.param() });
  createBufferSource = () => this.source("sample");
  createOscillator = () => this.source("ersatz");
  createBuffer = () => ({});
  decodeAudioData = async () => ({});
}

const load = async () => (await import("@/lib/audio")).piano;
const ok = async () => ({ arrayBuffer: async () => new ArrayBuffer(1) });
beforeEach(() => {
  started = [];
  vi.resetModules();
  vi.stubGlobal("window", { AudioContext: FakeContext });
  vi.stubGlobal("navigator", {});
});
afterEach(() => vi.unstubAllGlobals());

describe("Klavierton", () => {
  it("lädt nach einem Funkloch die fehlenden Klänge nach", async () => {
    const net = vi.fn(async (): Promise<unknown> => { throw new TypeError("offline"); });
    vi.stubGlobal("fetch", net);
    const piano = await load();
    await piano.preload();
    const count = net.mock.calls.length;
    // Netz ist wieder da, nur ein Klang fehlt noch
    let n = 0;
    net.mockImplementation(async () => { if (!n++) throw new TypeError("offline"); return ok(); });
    await piano.preload();
    expect(net).toHaveBeenCalledTimes(2 * count);
    await piano.preload();
    expect(net).toHaveBeenCalledTimes(2 * count + 1);
    await piano.preload();
    expect(net).toHaveBeenCalledTimes(2 * count + 1);
    piano.note(60, 11, 1, "rh");
    expect(started.map((s) => s.kind)).toEqual(["sample"]);
  });

  it("spielt Songs ohne Klänge mit dem Ersatzklang, zur richtigen Zeit und abbrechbar", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    const piano = await load();
    await piano.preload();
    const h = piano.note(60, 12, 1, "rh");
    expect(h.when).toBe(12);
    expect(started.length).toBeGreaterThan(0);
    expect(started.every((s) => s.kind === "ersatz" && s.when === 12 && s.stopped! > 13)).toBe(true);
    h.stop();
    expect(started.every((s) => s.stopped === 0)).toBe(true);
  });
});
