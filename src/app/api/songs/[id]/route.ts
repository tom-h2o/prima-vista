import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { deleteSong, getSong, updateSong, validatePatch } from "@/lib/server/songs";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Diesen Song gibt es nicht." }, { status: 404 });
const readId = async (ctx: Ctx) => {
  const { id } = await ctx.params;
  return /^\d{1,15}$/.test(id) ? Number(id) : null;
};

export const GET = guarded(async (_req: Request, ctx: Ctx) => {
  const id = await readId(ctx);
  const song = id === null ? null : await getSong(id);
  return song ? NextResponse.json(song) : notFound();
});

export const PATCH = guarded(async (request: Request, ctx: Ctx) => {
  const id = await readId(ctx);
  const patch = validatePatch(await request.json().catch(() => null));
  if (!patch) return NextResponse.json({ error: "Ungültige Änderung" }, { status: 400 });
  return id !== null && (await updateSong(id, patch)) ? NextResponse.json({ ok: true }) : notFound();
});

export const DELETE = guarded(async (_req: Request, ctx: Ctx) => {
  const id = await readId(ctx);
  return id !== null && (await deleteSong(id)) ? NextResponse.json({ ok: true }) : notFound();
});
