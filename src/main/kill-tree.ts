// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ending a program and everything it started. A child that runs a CLI through
// a shell is not the CLI: killing only the shell leaves the CLI running, and
// its pipes open, so the child never reports that it closed.

import type { ChildProcess, SpawnOptions } from 'child_process';

type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

/** The part of a child process that is used here. */
type Child = Pick<ChildProcess, 'pid' | 'kill'>;

interface Options {
  /** process.platform by default. */
  platform: string;
  /** Starts taskkill on Windows. */
  spawn: Spawn;
  /** Ms between the polite signal and the forced one. */
  graceMs: number;
  /** Ms after the forced signal when the caller is told that the tree is not going away (its pipes are still held). */
  settleMs: number;
  /** The tree did not end, or something of it still holds the pipes. */
  onGiveUp: () => void;
}

/** One signal to the whole tree of `child`: its process group on macOS and Linux (it was started detached), taskkill /T on Windows. */
export function signalTree(child: Child, signal: NodeJS.Signals, { platform, spawn }: Pick<Options, 'platform' | 'spawn'>): void {
  try {
    if (platform === 'win32' && child.pid) {
      const taskkill = spawn('taskkill', ['/pid', String(child.pid), '/T', ...(signal === 'SIGKILL' ? ['/F'] : [])], { stdio: 'ignore', windowsHide: true });
      // No taskkill to run: the shell alone, which is what a plain kill reaches.
      taskkill.on('error', () => {
        try {
          child.kill(signal);
        } catch {
          /* gone */
        }
      });
    } else if (platform !== 'win32' && child.pid) {
      process.kill(-child.pid, signal);
    } else {
      child.kill(signal);
    }
  } catch {
    try {
      child.kill(signal);
    } catch {
      /* gone */
    }
  }
}

/**
 * SIGTERM to the tree of `child`, then SIGKILL after `graceMs`, then `onGiveUp`
 * `settleMs` later, for a tree that still has not let go. `cancel` stops the
 * timers: the child ended.
 */
export function endTree(child: Child, options: Options): { cancel: () => void } {
  signalTree(child, 'SIGTERM', options);
  let giveUp: ReturnType<typeof setTimeout> | null = null;
  const force = setTimeout(() => {
    signalTree(child, 'SIGKILL', options);
    giveUp = setTimeout(options.onGiveUp, options.settleMs);
  }, options.graceMs);
  return {
    cancel() {
      clearTimeout(force);
      if (giveUp) clearTimeout(giveUp);
    },
  };
}
