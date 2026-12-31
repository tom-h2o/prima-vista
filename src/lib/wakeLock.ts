/** Lässt den Bildschirm an, bis die zurückgegebene Funktion aufgerufen wird. */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  let over = false;
  const request = async () => {
    if (asking || document.visibilityState !== "visible" || (lock && !lock.released)) return;
    asking = true;
    try {
      const next = await navigator.wakeLock?.request("screen");
      if (over) void next?.release();
      else lock = next ?? null;
    } catch {
      /* nicht erlaubt, z. B. bei schwachem Akku */
    }
    asking = false;
  };
  void request();
  // Verdeckt der Nutzer die Seite, hebt der Browser die Sperre auf und stellt sie nicht wieder her
  document.addEventListener("visibilitychange", request);
  return () => {
    over = true;
    document.removeEventListener("visibilitychange", request);
    void lock?.release();
  };
}
