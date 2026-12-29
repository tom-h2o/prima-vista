"use client";

import { KEY_COUNTS, midiKeyboard, type MidiState } from "@/lib/midi";
import { noteName } from "@/lib/notes";
import { Switch } from "./Switch";
import { useMidi } from "./useMidi";

function describe({ status, devices, last }: MidiState): string {
  switch (status) {
    case "unsupported":
      return "Dieser Browser kann keine Keyboards verbinden. Öffne Prima Vista am Computer in Chrome oder Edge.";
    case "connecting":
      return "Bitte erlaube im Browser den Zugriff auf MIDI-Geräte.";
    case "connected":
      return `${devices.join(", ")} · ${last === null ? "Drück zum Testen eine Taste" : `Zuletzt gespielt: ${noteName(last)}`}`;
    case "waiting":
      return "Kein Keyboard gefunden. Schalte es ein und prüfe das Kabel, es wird dann von selbst erkannt.";
    case "denied":
      return "Der Browser blockiert den Zugriff. Erlaube MIDI-Geräte über das Symbol links neben der Adresse und verbinde neu.";
    case "failed":
      return "Die Verbindung hat nicht geklappt. Schließe andere Musikprogramme und versuch es noch einmal.";
    default:
      return "Spiele die Noten auf deinem Keyboard statt auf dem Bildschirm";
  }
}

export function MidiSettings({ appSound }: { appSound: boolean }) {
  const midi = useMidi();
  const { status } = midi;
  const active = status === "connected" || status === "waiting" || status === "connecting";
  return (
    <>
      <h2 className="section-title">Keyboard</h2>
      <div className="glass settings-list">
        <div className="setting">
          <div className="setting-text">
            Keyboard über MIDI
            <span role="status" data-testid="midi-status" data-status={status}>
              {describe(midi)}
            </span>
          </div>
          {status !== "unsupported" && (
            <button type="button" className="glass-button" onClick={() => (active ? midiKeyboard.disconnect() : void midiKeyboard.connect())}>
              {active ? "Trennen" : "Verbinden"}
            </button>
          )}
        </div>
        {active && (
          <div className="setting">
            <div className="setting-text">
              Tasten
              <span>Töne, die dein Keyboard nicht hat, spielt beim Mitspielen die App</span>
            </div>
            <div className="glass segmented" role="group" aria-label="Tasten">
              {KEY_COUNTS.map((k) => (
                <button key={k} type="button" aria-pressed={midi.keys === k} onClick={() => midiKeyboard.setKeys(k)}>
                  {k}
                </button>
              ))}
            </div>
          </div>
        )}
        {active && (
          <div className="setting">
            <div className="setting-text">
              Ton aus der App
              <span>
                {midi.sound && !appSound
                  ? "Bleibt stumm, solange oben „Ton“ ausgeschaltet ist"
                  : "Nur nötig, wenn dein Keyboard selbst stumm ist. Sonst hörst du jeden Ton doppelt"}
              </span>
            </div>
            <Switch label="Ton aus der App" checked={midi.sound} onChange={(v) => midiKeyboard.setSound(v)} />
          </div>
        )}
      </div>
    </>
  );
}
