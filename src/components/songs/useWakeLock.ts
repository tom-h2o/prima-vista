import { useEffect } from "react";
import { keepAwake } from "@/lib/wakeLock";

/** Lässt den Bildschirm an, solange `active` gilt. */
export function useWakeLock(active: boolean) {
  useEffect(() => (active ? keepAwake() : undefined), [active]);
}
