// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the screen is locked. A Mac and Windows say it to Electron. On Linux
// the desktop says it to the login service (systemd-logind); a program that
// locks the screen and tells nobody is not known, and the guide says so.

import type { PowerMonitor } from 'electron';

export interface ScreenLockDeps {
  platform: string;
  env: NodeJS.ProcessEnv;
  powerMonitor: Pick<PowerMonitor, 'getSystemIdleState'>;
  run: (program: string, args: string[]) => Promise<{ stdout: string }>;
}

// How long without a key makes the user idle: it changes nothing here.
const IDLE_SECONDS = 60;

/** What the login service says of it: "yes" or "no", and nothing where there is none. */
async function hintOf({ env, run }: Pick<ScreenLockDeps, 'env' | 'run'>): Promise<string> {
  try {
    const { stdout } = await run('loginctl', ['show-session', env.XDG_SESSION_ID ?? 'auto', '--property=LockedHint', '--value']);
    return stdout.trim();
  } catch {
    return '';
  }
}

export const screenLock = ({ platform, env, powerMonitor, run }: ScreenLockDeps) => async (): Promise<boolean> =>
  powerMonitor.getSystemIdleState(IDLE_SECONDS) === 'locked' || (platform === 'linux' && await hintOf({ env, run }) === 'yes');

/** Whether a lock would be known: on Linux, only where there is that service. */
export const canTellLock = ({ platform, env, run }: Pick<ScreenLockDeps, 'platform' | 'env' | 'run'>) => async (): Promise<boolean> =>
  platform !== 'linux' || ['yes', 'no'].includes(await hintOf({ env, run }));
