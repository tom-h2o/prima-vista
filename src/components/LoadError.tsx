"use client";

import { useState } from "react";
import { useApp } from "./AppProvider";

/** Erscheint, wenn noch nie ein Stand geladen wurde und der Server nicht antwortet. */
export function LoadError() {
  const { refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await refresh();
    setBusy(false);
  };
  return (
    <div className="glass card load-error" role="alert">
      <h2>Keine Verbindung</h2>
      <p>Dein Fortschritt konnte nicht geladen werden.</p>
      <div className="actions">
        <button type="button" className="glass-button glass-button--primary" onClick={retry} disabled={busy}>
          {busy ? "Lade …" : "Erneut versuchen"}
        </button>
      </div>
    </div>
  );
}
