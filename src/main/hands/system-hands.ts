// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands where the app itself may move the mouse, which are a process of its
// own (hand-process.ts). On Wayland no program may, and on a Mac only the one
// that has the permission for it.

import type { Screen } from 'electron';
import { worker } from '../app-paths';
import { HandProcess, type HandChild } from './hand-process';
import type { Hands } from './hands';

interface SpawnOptions {
  env: NodeJS.ProcessEnv;
  detached: boolean;
  windowsHide: boolean;
  stdio: ['pipe', 'pipe', 'ignore'];
}
export type SpawnHands = (file: string, args: string[], options: SpawnOptions) => HandChild;

export interface HandsDeps {
  env: NodeJS.ProcessEnv;
  screen: Pick<Screen, 'dipToScreenPoint'>;
  spawn: SpawnHands;
  /** Somebody is at the mouse or the keyboard. */
  touched: () => void;
}

export function processHands({ env, screen, spawn, touched }: HandsDeps): Hands {
  return new HandProcess({
    // On its own, so that what ends the app does not end it before it let go of what is down.
    start: () =>
      spawn(process.execPath, [worker('screen-hands'), String(process.pid)], {
        env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        detached: true,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      }),
    toPixels: (at) => screen.dipToScreenPoint(at),
    touched,
  });
}
