import { NextResponse } from "next/server";
import { deleteSong, getSong, updateSong, validatePatch } from "@/lib/server/songs";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Diesen Song gibt es nicht." }, { status: 404 });
const readId = async (ctx: Ctx) => {
  const { id } = await ctx.params;
  return /^\d{1,15}$/.test(id) ? Number(id) : null;
};

export async function GET(_req: Request, ctx: Ctx) {
  const id = await readId(ctx);
  const song = id === null ? null : await getSong(id);
  return song ? NextResponse.json(song) : notFound();
}

export async function PATCH(request: Request, ctx: Ctx) {
  const id = await readId(ctx);
  const patch = validatePatch(await request.json().catch(() => null));
  if (!patch) return NextResponse.json({ error: "Ungültige Änderung" }, { status: 400 });
  return id !== null && (await updateSong(id, patch)) ? NextResponse.json({ ok: true }) : notFound();
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const id = await readId(ctx);
  return id !== null && (await deleteSong(id)) ? NextResponse.json({ ok: true }) : notFound();
}
