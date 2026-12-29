"use client";

import { useSyncExternalStore } from "react";
import { readQueue, songRunQueue } from "@/lib/roundQueue";
import { ClefMark } from "./Splash";

const OLD_HOST = "prima-vista-rho.vercel.app";
const HOME = "https://prima-vista.040labs.de";

const never = () => () => {};
const onServer = () => false;

/** Unter der alten Adresse klappt die Anmeldung nicht. Dort steht nur noch, wohin die App umgezogen ist. */
export function Moved({ children }: { children: React.ReactNode }) {
  const moved = useSyncExternalStore(never, () => location.hostname === OLD_HOST, onServer);
  if (!moved) return children;
  const waiting = readQueue().length + songRunQueue.read().length;
  return (
    <main className="login">
      <div className="glass card">
        <ClefMark className="brand-clef" />
        <h1>Prima Vista ist umgezogen</h1>
        <p>Die neue Adresse ist <strong>prima-vista.040labs.de</strong>. Dein Fortschritt und deine Songs sind schon dort. Lege die App von dort neu auf den Home-Bildschirm.</p>
        {waiting > 0 && (
          <p className="error" role="alert">
            {waiting === 1 ? "Eine Übung ist" : `${waiting} Übungen sind`} nur auf diesem Gerät gespeichert und noch nicht übertragen. Lösche diese App und ihre Browserdaten noch nicht.
          </p>
        )}
        <a className="glass-button glass-button--primary" href={HOME + location.pathname + location.search}>
          Zur neuen Adresse
        </a>
      </div>
    </main>
  );
}
