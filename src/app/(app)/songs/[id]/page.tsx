"use client";

import { PlayerScreen } from "@/components/songs/PlayerScreen";
import { SongLoader } from "@/components/songs/SongLoader";

export default function SongPage() {
  return <SongLoader>{(song) => <PlayerScreen song={song} />}</SongLoader>;
}
