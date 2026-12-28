"use client";

import { ReviewScreen } from "@/components/songs/ReviewScreen";
import { SongLoader } from "@/components/songs/SongLoader";

export default function ReviewPage() {
  return <SongLoader>{(song) => <ReviewScreen song={song} />}</SongLoader>;
}
