import { useEffect } from "react";

/** Lässt den Bildschirm an, solange `active` gilt. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    navigator.wakeLock?.request("screen").then(
      (l) => (over ? void l.release() : void (lock = l)),
      () => {},
    );
    return () => {
      over = true;
      void lock?.release();
    };
  }, [active]);
}
