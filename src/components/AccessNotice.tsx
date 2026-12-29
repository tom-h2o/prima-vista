"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { hasUnsaved, useAccess, useAsked } from "@/lib/access";
import { openLogin, signOut } from "@/lib/pforte";
import { useApp } from "./AppProvider";
import { ClefMark } from "./Splash";

const FAILED = "Die Anmeldung ist gerade nicht erreichbar. Versuche es gleich noch einmal.";

/** Zeigt, wenn die Anmeldung fehlt. Zur Pforte geht es nur auf Tippen, damit nichts Angefangenes verloren geht. */
export function AccessNotice() {
  const access = useAccess();
  const asked = useAsked();
  const { state, refresh } = useApp();
  const practising = usePathname().startsWith("/ueben");
  const [later, setLater] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setLater(false);
    setAsking(false);
    setError("");
  }, [access, asked]);

  const attempt = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(FAILED);
    }
    setBusy(false);
  };
  const login = () =>
    attempt(async () => {
      if (!(await openLogin())) throw new Error();
    });

  if (access === "no-access") {
    return (
      <div className="overlay access-gate" role="dialog" aria-modal="true" aria-label="Kein Zugang">
        <div className="glass card">
          <h2>Kein Zugang</h2>
          <p>Dein Konto ist für Prima Vista nicht freigeschaltet.</p>
          <p className="error" role="alert">{error}</p>
          <div className="actions">
            <button type="button" className="glass-button" disabled={busy} onClick={() => attempt(signOut)}>
              Abmelden
            </button>
            <button type="button" className="glass-button glass-button--primary" disabled={busy} onClick={() => attempt(refresh)}>
              Erneut prüfen
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (access !== "signed-out") return null;

  if (!state) {
    return (
      <div className="overlay access-gate" role="dialog" aria-modal="true" aria-label="Anmelden">
        <div className="glass card">
          <ClefMark className="brand-clef" />
          <h2>Prima Vista</h2>
          <p className="error" role="alert">{error}</p>
          <button type="button" className="glass-button glass-button--primary" disabled={busy} onClick={login} autoFocus>
            Anmelden
          </button>
        </div>
      </div>
    );
  }
  // Während einer Übung nicht stören, sie wird auf dem Gerät gemerkt
  if (later || practising) return null;
  return (
    <div className="glass access-toast" role="status">
      <p>
        {error ||
          (asking
            ? "Auf dieser Seite ist noch etwas ungespeichert. Melde dich in einem neuen Tab an und versuche es hier noch einmal."
            : "Du bist abgemeldet. Deine Übungen bleiben auf diesem Gerät und werden nach dem Anmelden übertragen.")}
      </p>
      <div className="actions">
        {asking ? (
          <>
            <button type="button" className="glass-button" disabled={busy} onClick={login}>
              Verwerfen und anmelden
            </button>
            <button type="button" className="glass-button glass-button--primary" onClick={() => {
                window.open("/", "_blank");
                setLater(true); // gibt die Seite für den zweiten Versuch frei
              }}
            >
              Neuer Tab
            </button>
          </>
        ) : (
          <>
            <button type="button" className="glass-button" onClick={() => setLater(true)}>
              Später
            </button>
            <button type="button" className="glass-button glass-button--primary" disabled={busy} onClick={() => (hasUnsaved() ? setAsking(true) : login())}>
              Anmelden
            </button>
          </>
        )}
      </div>
    </div>
  );
}
