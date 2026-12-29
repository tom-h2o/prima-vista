import { NextResponse } from "next/server";
import { guarded } from "@/lib/server/access";
import { storageMode } from "@/lib/server/files";
import { missingConfig } from "@/lib/server/recognize";
import { createSong, listSongs, validateSong } from "@/lib/server/songs";
import type { SongList } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = guarded(async () => {
  const upload = storageMode();
  const list: SongList = { songs: await listSongs(), upload, pdfMissing: [...missingConfig(), ...(upload === "missing" ? ["Blob-Speicher"] : [])] };
  return NextResponse.json(list);
});

export const POST = guarded(async (request: Request) => {
  const song = validateSong(await request.json().catch(() => null));
  if (!song) return NextResponse.json({ error: "Ungültiger Song" }, { status: 400 });
  return NextResponse.json(await createSong(song));
});
