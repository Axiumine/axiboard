// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the system says of the microphone. macOS asks the user the first time,
// and after a no only its own settings can change it.
import type { MicrophoneLoss } from '../../common/ipc/listening-api';

export interface AccessDeps {
  platform: string;
  /** Electron's, on the Mac. */
  systemPreferences: { getMediaAccessStatus(kind: 'microphone'): string; askForMediaAccess(kind: 'microphone'): Promise<boolean> };
}

export async function mayHear({ platform, systemPreferences }: AccessDeps): Promise<boolean> {
  if (platform !== 'darwin') return true;
  const status = systemPreferences.getMediaAccessStatus('microphone');
  return status === 'granted' || (status === 'not-determined' && (await systemPreferences.askForMediaAccess('microphone')));
}

const WHERE: Readonly<Record<string, string>> = {
  darwin: 'macOS does not let Axiboard use the microphone. Turn it on in System Settings › Privacy & Security › Microphone.',
  win32: 'Windows does not let Axiboard use the microphone. Turn it on in Settings › Privacy & security › Microphone.',
};

/** Why the microphone is not open, for the user. */
export function wordsFor(why: unknown, platform: string): string {
  const words: Readonly<Record<MicrophoneLoss, string>> = {
    denied: WHERE[platform] ?? 'The system does not let Axiboard use the microphone.',
    missing: 'No microphone is connected.',
    unplugged: 'The microphone was unplugged.',
    failed: 'The microphone does not open. Another app may be using it.',
  };
  return Object.entries(words).find(([code]) => code === why)?.[1] ?? words.failed;
}
