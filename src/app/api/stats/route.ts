import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { getStats, isValidDate } from "@/lib/server/repo";
import { localDateString } from "@/lib/dates";

export const dynamic = "force-dynamic";

export const GET = guarded(async (request: Request) => {
  const today = new URL(request.url).searchParams.get("today");
  return NextResponse.json(await getStats(isValidDate(today) ? today : localDateString()));
});
