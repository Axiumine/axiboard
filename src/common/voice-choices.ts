// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice as the app reads them: what is saved, or what each is before
// anyone chooses.
import { fieldsOf } from './unknown-values';
import { VOICE_FIELDS } from '../../shared/src/settings-voice';

export interface VoiceChoices {
  /** '' for the engine that is best on this computer. */
  engine: string;
  /** 'it'; '' for the engine to find it. */
  language: string;
  /** As the shortcuts are written ('Ctrl+Alt+KeyV'), '' for none. */
  shortcut: string;
  /** The name of the microphone, '' for the system's. */
  microphone: string;
  isAlwaysListening: boolean;
  /** The model of Ollama that is given what no command says word by word; '' for none. */
  model: string;
}

const defaultOf = (key: string): unknown => VOICE_FIELDS.find((field) => field.key === key)?.default;

/** The keys that open the microphone before anyone chooses. On Windows Ctrl+Alt is AltGr: Ctrl+Alt+V is how a Czech or a Hungarian keyboard writes "@". */
export const usualVoiceKeys = (platform: string): string => (platform === 'win32' ? 'Cmd+Alt+KeyV' : String(defaultOf('voiceShortcut')));

export function voiceChoices(saved: unknown): VoiceChoices {
  const values = fieldsOf(saved);
  const chosen = (key: string): unknown => values[key] ?? defaultOf(key);
  const text = (key: string): string => String(chosen(key));
  return {
    engine: text('voiceEngine'), language: text('voiceLanguage'), shortcut: text('voiceShortcut'), microphone: text('voiceMicrophone'),
    isAlwaysListening: chosen('voiceAlwaysListening') === true, model: text('voiceModel').trim(),
  };
}
