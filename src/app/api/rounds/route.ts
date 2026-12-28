import { NextResponse } from "next/server";
import { isValidDate, saveRound, validateRound } from "@/lib/server/repo";

export async function POST(request: Request) {
  const round = validateRound(await request.json().catch(() => null));
  if (!round) return NextResponse.json({ error: "Ungültige Runde" }, { status: 400 });
  const today = new URL(request.url).searchParams.get("today");
  return NextResponse.json(await saveRound(round, isValidDate(today) ? today : undefined));
}
