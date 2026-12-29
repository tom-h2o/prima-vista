// Eine fertige Datei an den Nutzer geben: auf Handy und Tablet über das Teilen-Menü, sonst als Download.

/** Der Browser verlangt für das Teilen-Menü einen frischen Tipp, das Erstellen hat zu lange gedauert. */
export class NeedsTap extends Error {}

export async function deliver(file: File): Promise<void> {
  // Auf dem Home-Bildschirm des iPhones funktionieren Downloads nicht zuverlässig
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (e) {
      const { name } = e as Error;
      if (name === "AbortError") return; // Menü geschlossen
      if (name === "NotAllowedError") throw new NeedsTap();
      console.error(e);
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
