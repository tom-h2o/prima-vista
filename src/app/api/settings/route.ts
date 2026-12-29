import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { isValidDate, saveSettings } from "@/lib/server/repo";
import { localDateString } from "@/lib/dates";

export const PUT = guarded(async (request: Request) => {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Ungültig" }, { status: 400 });
  const today = new URL(request.url).searchParams.get("today");
  return NextResponse.json(await saveSettings(body, isValidDate(today) ? today : localDateString()));
});
