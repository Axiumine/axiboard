// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice, put together with the app: each of its services is made here, so
// that main.ts has one call for all of them. What a service needs of main.ts is
// a field of VoiceDeps.
import { AppCommands } from './app-commands';
import type { AppCommandsDeps } from './app-commands';

export type VoiceDeps = AppCommandsDeps;

export function createVoice(deps: VoiceDeps): { commands: AppCommands } {
  return { commands: new AppCommands(deps) };
}
