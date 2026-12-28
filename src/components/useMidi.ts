import { useSyncExternalStore } from "react";
import { MIDI_OFF, midiKeyboard } from "@/lib/midi";

export const useMidi = () => useSyncExternalStore(midiKeyboard.subscribe, midiKeyboard.getState, () => MIDI_OFF);
