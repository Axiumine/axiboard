// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stopping a git that an action started, with all it started: a push runs git-receive-pack or ssh, a commit its hooks.
// Killing git alone leaves them running, and a remote still moves after "cancelled".

import cp from 'child_process'; // not destructured: tests stub cp.spawn directly
import { endTree } from './kill-tree';

/** How long the tree gets to end by itself, and then after the forced signal. */
const GRACE_MS = 2000;

interface StoppableRun {
  args: string[];
  cwd: string | undefined;
  /** What its environment has besides, or in place of, the app's. */
  env: Record<string, string>;
  signal: AbortSignal | undefined;
}

/**
 * Starts git in a process group of its own (Windows has taskkill /T): when `signal` aborts, all of it ends. A tree that
 * still holds the output after the forced signal is told to the child's `error` listeners. `unstop` is for a child
 * that ended: a later abort stops nothing. One already stopped still gets the forced signal, as git may be gone while
 * a hook that ignores the first one runs on. Stopped before it could start, nothing is run: it throws.
 */
export function startStoppable({ args, cwd, env, signal }: StoppableRun): { child: cp.ChildProcessWithoutNullStreams; unstop: () => void } {
  signal?.throwIfAborted();
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
  const child = cp.spawn('git', args, { cwd, detached: process.platform !== 'win32', env: { ...process.env, ...env } });
  const stop = (): void => {
    const gone = (): unknown => child.emit('error', new Error(`git ${args[0]} was stopped`));
    // Windows ends a console program by force alone: no grace there.
    endTree(child, { platform: process.platform, spawn: cp.spawn, graceMs: process.platform === 'win32' ? 0 : GRACE_MS, settleMs: GRACE_MS, onGiveUp: gone });
  };
  signal?.addEventListener('abort', stop, { once: true });
  const unstop = (): void => signal?.removeEventListener('abort', stop);
  return { child, unstop };
}
