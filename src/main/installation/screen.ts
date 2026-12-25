// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Screen, the program that sees the screen of a Mac, in the check of the installation. macOS gives the
// permission to that program and not to the app, and only the program can ask what it was given: it is not started for it.
import path from 'node:path';
import type { InstallationFinding } from '../../../shared/src/installation';
import type { Computer } from './commands';
import type { PartCheck } from './service';

export interface ScreenDeps {
  computer: Computer;
  screen: {
    /** The user lets sessions look at the screen. */
    isOn: () => boolean;
    isThere: () => boolean;
    /** macOS is new enough for it. */
    isForThisMac: () => boolean;
    /** Its files are as they were signed. */
    isWhole: () => Promise<boolean>;
  };
}

/** Where the app starts it from (screen/mac-program.ts). */
export const screenAppBeside = (execPath: string): string => path.join(path.dirname(path.dirname(execPath)), 'Helpers', `${path.basename(execPath)} Screen.app`);

const AGAIN = 'Installing Axiboard again may repair it.';

async function checkScreen({ computer, screen }: ScreenDeps): Promise<InstallationFinding> {
  if (computer.platform !== 'darwin') return { state: 'unavailable', text: 'Only a Mac needs it: here Axiboard looks at the screen by itself.' };
  if (!screen.isOn()) return { state: 'optional', text: 'Turned off: sessions do not look at the screen.' };
  if (!screen.isThere()) return { state: 'fix', source: 'app', text: `It is missing from Axiboard, so sessions cannot look at the screen. ${AGAIN}` };
  if (!screen.isForThisMac()) return { state: 'unavailable', text: 'It needs macOS 14 or newer.' };
  if (!await screen.isWhole()) return { state: 'fix', source: 'app', text: `Its signature is not valid: some of its files changed. ${AGAIN}` };
  return { state: 'unknown', source: 'app', text: 'It is there, and whole. Whether macOS lets it record the screen can only be told while it runs.' };
}

export const screenParts = (deps: ScreenDeps): PartCheck[] => [
  { id: 'screen', label: 'Axiboard Screen', check: () => checkScreen(deps) },
];
