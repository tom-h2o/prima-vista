import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { openFile } from "@/lib/server/files";
import { songFile } from "@/lib/server/songs";

export const GET = guarded(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const key = /^\d{1,15}$/.test(id) ? await songFile(Number(id)) : null;
  const stream = key && (await openFile(key));
  if (!stream) return NextResponse.json({ error: "Zu diesem Song gibt es keine Originaldatei." }, { status: 404 });
  return new Response(stream, { headers: { "Content-Type": "application/pdf", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
});
