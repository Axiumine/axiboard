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

export function screenLock({ platform, env, powerMonitor, run }: ScreenLockDeps): () => Promise<boolean> {
  const isHinted = async (): Promise<boolean> => {
    const { stdout } = await run('loginctl', ['show-session', env.XDG_SESSION_ID ?? 'auto', '--property=LockedHint', '--value']);
    return stdout.trim() === 'yes';
  };
  return async () => {
    if (powerMonitor.getSystemIdleState(IDLE_SECONDS) === 'locked') return true;
    return platform === 'linux' ? isHinted().catch(() => false) : false;
  };
}
