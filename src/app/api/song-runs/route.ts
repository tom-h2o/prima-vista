import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { isValidDate } from "@/lib/server/repo";
import { saveRun, validateRun } from "@/lib/server/songRuns";

export const POST = guarded(async (request: Request) => {
  const run = validateRun(await request.json().catch(() => null));
  if (!run) return NextResponse.json({ error: "Ungültiges Ergebnis" }, { status: 400 });
  const today = new URL(request.url).searchParams.get("today");
  const saved = await saveRun(run, isValidDate(today) ? today : undefined);
  return saved ? NextResponse.json(saved) : NextResponse.json({ error: "Diesen Song gibt es nicht." }, { status: 404 });
});
