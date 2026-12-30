import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepAwake } from "@/lib/wakeLock";

let visible: string;
let change: () => void;
let locks: { released: boolean; release: () => Promise<void> }[];
const settle = () => new Promise((r) => setTimeout(r));
beforeEach(() => {
  visible = "visible";
  locks = [];
  const target = new EventTarget();
  vi.stubGlobal("document", {
    get visibilityState() { return visible; },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  });
  change = () => {
    // So macht es der Browser: Verdeckt endet die Sperre von selbst
    if (visible !== "visible") locks.forEach((l) => (l.released = true));
    target.dispatchEvent(new Event("visibilitychange"));
  };
  vi.stubGlobal("navigator", {
    wakeLock: {
      request: async () => {
        const l = { released: false, release: async () => void (l.released = true) };
        locks.push(l);
        return l;
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());
const held = () => locks.filter((l) => !l.released).length;

it("hält den Bildschirm auch nach einem Ausflug in einen anderen Tab an", async () => {
  const stop = keepAwake();
  await settle();
  expect(held()).toBe(1);
  visible = "hidden";
  change();
  await settle();
  expect(held()).toBe(0);
  visible = "visible";
  change();
  change();
  await settle();
  expect(held()).toBe(1);
  stop();
  await settle();
  expect(held()).toBe(0);
  change();
  await settle();
  expect(held()).toBe(0);
});

it("gibt eine Sperre frei, die erst nach dem Beenden kommt", async () => {
  keepAwake()();
  await settle();
  expect(held()).toBe(0);
});

it("stört nicht, wenn der Browser das nicht kann", async () => {
  vi.stubGlobal("navigator", {});
  expect(() => keepAwake()()).not.toThrow();
});
