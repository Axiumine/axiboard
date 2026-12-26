// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// factory-awake.ts: the computer does not go to sleep on its own while the factory works (a stage runs, or a merge waits for the checks
// of its pull request): a night of jobs would otherwise stop at the first idle minutes. The app's own guard (main.ts) looks at
// the terminals only. It cannot hold a laptop whose lid is closed.
import type { PowerSaveBlocker } from 'electron';
import { createPowerSaveGuard } from '../window-lifecycle';

type Blocker = Pick<PowerSaveBlocker, 'start' | 'stop'>;

/** Electron's own, read when the factory first works: tests load this module without it. */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: Electron is not there when a test loads this module
const electronBlocker = (): Blocker => (require('electron') as typeof import('electron')).powerSaveBlocker;

/** Hears how much is under way, and keeps the computer awake while it is not zero. */
function createAwake(blocker: () => Blocker): (underWay: number) => void {
  let working = 0;
  const guard = createPowerSaveGuard({
    powerSaveBlocker: { start: (type) => blocker().start(type), stop: (id) => blocker().stop(id) },
    wanted: () => working > 0,
  });
  return (underWay) => {
    working = underWay;
    guard.update();
  };
}

export { createAwake, electronBlocker };
