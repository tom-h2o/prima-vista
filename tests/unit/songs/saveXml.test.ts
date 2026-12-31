import { beforeEach, expect, it, vi } from "vitest";

const patchSong = vi.fn();
vi.mock("@/lib/songs/api", () => ({ patchSong }));
const { dropXml, flushXml, saveXml } = await import("@/lib/songs/saveXml");

let sent: string[];
let finish: ((e?: Error) => void)[];
beforeEach(() => {
  sent = [];
  finish = [];
  patchSong.mockReset().mockImplementation((_id: number, p: { xml: string }) => {
    sent.push(p.xml);
    return new Promise<void>((ok, no) => finish.push((e) => (e ? no(e) : ok())));
  });
});
const settle = () => new Promise((r) => setTimeout(r));

it("sendet nacheinander und lässt überholte Fassungen aus", async () => {
  const a = saveXml(1, "a");
  void saveXml(1, "b");
  void saveXml(1, "c");
  let done = false;
  void flushXml(1).then(() => (done = true));
  finish[0]();
  await settle();
  expect(sent).toEqual(["a", "c"]);
  expect(done).toBe(false);
  finish[1]();
  await a;
  await settle();
  expect(done).toBe(true);
  await flushXml(1);
  expect(sent).toEqual(["a", "c"]);
});

it("behält eine gescheiterte Fassung, bis sie gespeichert oder verworfen ist", async () => {
  const a = saveXml(2, "a");
  finish[0](new Error("offline"));
  await expect(a).rejects.toThrow("offline");
  const again = flushXml(2);
  expect(sent).toEqual(["a", "a"]);
  finish[1](new Error("offline"));
  await expect(again).rejects.toThrow("offline");
  dropXml(2);
  await flushXml(2);
  expect(sent).toHaveLength(2);
});

it("trennt verschiedene Songs", async () => {
  void saveXml(3, "a");
  await flushXml(4);
  expect(sent).toEqual(["a"]);
  finish[0]();
});
