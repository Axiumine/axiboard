// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a yes is said: with the microphone opened by the user, as always
// listening takes whatever says the app's name (src/main/voice/levels.ts).
import type { VoiceShortcutState } from '../ipc/listening-api';
import { showKeys } from './keys';

/** "Press Ctrl+Alt+V and say yes, or click": with no keys that work from any app, it is the microphone in the voice's window that is pressed. */
export const sayByHand = (what: string, shortcut: Pick<VoiceShortcutState, 'keys' | 'isOn'> | undefined, isMac: boolean): string =>
  `Press ${shortcut?.isOn ? showKeys(shortcut.keys, isMac) : 'the microphone'} and say ${what}, or click`;
