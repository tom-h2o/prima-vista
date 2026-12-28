// Kleiner Ersatz für die Claude-API: streamt eine vorbereitete Antwort und merkt sich die Anfragen.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type FakeReply = { json?: unknown; text?: string; stop?: string; status?: number; error?: { type: string; message: string } };
export interface FakeApi {
  url: string;
  requests: { headers: Record<string, unknown>; body: any }[];
  close: () => Promise<void>;
}

export async function fakeAnthropic(reply: (body: any, n: number) => FakeReply, port = 0): Promise<FakeApi> {
  const requests: FakeApi["requests"] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.method !== "POST") return void res.end("ok");
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push({ headers: req.headers, body });
      const r = reply(body, requests.length - 1);
      if (r.error) {
        res.writeHead(r.status ?? 400, { "content-type": "application/json" });
        return void res.end(JSON.stringify({ type: "error", error: r.error }));
      }
      const text = r.text ?? JSON.stringify(r.json);
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
      send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      for (let i = 0; i < text.length; i += 500) send("content_block_delta", { index: 0, delta: { type: "text_delta", text: text.slice(i, i + 500) } });
      send("content_block_stop", { index: 0 });
      send("message_delta", { delta: { stop_reason: r.stop ?? "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } });
      send("message_stop", {});
      res.end();
    });
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () => new Promise((ok) => server.close(() => ok())),
  };
}
