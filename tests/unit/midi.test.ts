import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inputBus, type NoteInput } from "@/lib/input";
import { MidiKeyboard } from "@/lib/midi";

/** Nachgebautes Web MIDI: ein Keyboard, das man ein- und ausstecken kann */
function fakeMidi(names: string[] = ["Testkeyboard"]) {
  const inputs = new Map(names.map((name, i) => [String(i), { name, state: "connected", onmidimessage: null as null | ((e: { data: Uint8Array }) => void) }]));
  const access = { inputs, onstatechange: null as null | (() => void) };
  return {
    access,
    request: vi.fn(async () => access),
    send: (...data: number[]) => inputs.forEach((i) => i.onmidimessage?.({ data: new Uint8Array(data) })),
    plug: (on: boolean) => {
      inputs.forEach((i) => (i.state = on ? "connected" : "disconnected"));
      access.onstatechange?.();
    },
  };
}

let store: Map<string, string>;
let heard: NoteInput[];
let off: () => void;
const played = vi.fn();
const make = () => new MidiKeyboard(played);
beforeEach(() => {
  store = new Map();
  heard = [];
  played.mockClear();
  off = inputBus.subscribe((n) => heard.push(n));
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => {
  off();
  vi.unstubAllGlobals();
});
const browser = (request?: unknown) => vi.stubGlobal("navigator", request ? { requestMIDIAccess: request } : {});

describe("Keyboard über MIDI", () => {
  it("meldet gespielte Tasten an die Übung, aber kein Loslassen und keine Taktsignale", async () => {
    const m = fakeMidi();
    browser(m.request);
    const k = make();
    await k.connect();
    expect(k.getState()).toMatchObject({ status: "connected", devices: ["Testkeyboard"] });
    m.send(0x90, 60, 80); // c' gedrückt
    m.send(0x80, 60, 0); // losgelassen
    m.send(0x90, 60, 0); // losgelassen, andere Schreibweise
    m.send(0xf8); // Taktsignal
    m.send(0xb0, 64, 127); // Pedal
    m.send(0x93, 48, 1); // anderer Kanal, ganz leise
    m.send(0x99, 38, 90); // Schlagzeug-Kanal
    expect(heard.map((n) => [n.midi, n.source])).toEqual([[60, "midi"], [48, "midi"]]);
    expect(k.getState().last).toBe(48);
  });

  it("lässt den Ton in der App aus, bis man ihn einschaltet, und merkt sich das", async () => {
    const m = fakeMidi();
    browser(m.request);
    const k = make();
    await k.connect();
    m.send(0x90, 60, 80);
    expect(played).not.toHaveBeenCalled();
    k.setSound(true);
    m.send(0x90, 62, 80);
    expect(played).toHaveBeenCalledExactlyOnceWith(62);
    expect(make().getState().sound).toBe(false);
    const next = make();
    await next.restore();
    expect(next.getState()).toMatchObject({ sound: true, status: "connected" });
  });

  it("merkt sich die Tastenzahl, üblich sind 61", async () => {
    browser(fakeMidi().request);
    const k = make();
    expect(k.getState().keys).toBe(61);
    k.setKeys(88);
    const next = make();
    await next.restore();
    expect(next.getState().keys).toBe(88);
    store.set("pv-midi", '{"keys":12}');
    const odd = make();
    await odd.restore();
    expect(odd.getState().keys).toBe(61);
  });

  it("merkt Aus- und Einstecken", async () => {
    const m = fakeMidi();
    browser(m.request);
    const k = make();
    const changes = vi.fn();
    k.subscribe(changes);
    await k.connect();
    m.plug(false);
    expect(k.getState()).toMatchObject({ status: "waiting", devices: [] });
    m.plug(true);
    expect(k.getState().status).toBe("connected");
    m.send(0x90, 60, 80);
    expect(heard).toHaveLength(1);
    expect(changes).toHaveBeenCalled();
  });

  it("verbindet nach dem Neuladen nur, wenn es eingeschaltet war", async () => {
    const m = fakeMidi();
    browser(m.request);
    await make().restore();
    expect(m.request).not.toHaveBeenCalled();
    const k = make();
    await k.connect();
    k.disconnect();
    m.send(0x90, 60, 80);
    expect(heard).toHaveLength(0);
    expect(k.getState().status).toBe("off");
    await make().restore();
    expect(m.request).toHaveBeenCalledTimes(1);
  });

  it("bleibt aus, wenn man während der Rückfrage des Browsers abschaltet", async () => {
    const m = fakeMidi();
    let answer!: () => void;
    browser(() => new Promise((ok) => (answer = () => ok(m.access))));
    const k = make();
    const wait = k.connect();
    expect(k.getState().status).toBe("connecting");
    k.disconnect();
    answer();
    await wait;
    m.send(0x90, 60, 80);
    expect(k.getState().status).toBe("off");
    expect(heard).toHaveLength(0);
  });

  it("nennt fehlende Unterstützung, Ablehnung und andere Fehler getrennt", async () => {
    browser();
    const a = make();
    await a.restore();
    expect(a.getState().status).toBe("unsupported");
    for (const [name, status] of [["NotAllowedError", "denied"], ["SecurityError", "denied"], ["InvalidStateError", "failed"]]) {
      browser(async () => { throw new DOMException("nein", name); });
      const k = make();
      await k.connect();
      expect(k.getState().status).toBe(status);
    }
  });
});
