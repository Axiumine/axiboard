// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command of a condition: it runs in a login shell, as the user set it, and
// only a hash of what it prints on its standard output is kept.
import cp from 'child_process';
import crypto from 'crypto';
import type { Readable } from 'stream';
import { endTree } from '../kill-tree';

interface CommandLimits {
  /** How long it may run. */
  timeoutMs?: number;
  /** How much it may print. */
  maxBytes?: number;
}

/** The hash of what it printed, or why there is none. */
type CommandResult = { hash: string; failed?: undefined } | { failed: string; hash?: undefined };

const TIMEOUT_MS = 60_000;
const MAX_BYTES = 1024 * 1024;
/** How long after the signal to end it is forced, and how long its pipes are waited for once the shell has ended. */
const GRACE_MS = 2000;
const PIPE_WAIT_MS = 1000;

/** The shell and its arguments: the user's login shell, so their PATH is there, or cmd.exe. */
function shellOf(command: string, env: NodeJS.ProcessEnv): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', command] };
  return { file: env.SHELL || '/bin/sh', args: ['-lc', command] };
}

/** The command, started. */
function start(command: string, cwd: string, env: NodeJS.ProcessEnv): cp.ChildProcessByStdio<null, Readable, null> {
  const { file, args } = shellOf(command, env);
  return cp.spawn(file, args, {
    cwd, env,
    // What it says on stderr changes from run to run (warnings, progress): it is not part of the answer.
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsVerbatimArguments: process.platform === 'win32',
    // Its own process group, so a timeout ends what the shell started too.
    detached: process.platform !== 'win32',
  });
}

/** Runs `command` in `cwd`. It never rejects. */
function runCommand(command: string, cwd: string, env: NodeJS.ProcessEnv, { timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES }: CommandLimits = {}): Promise<CommandResult> {
  return new Promise((resolve) => {
    const hash = crypto.createHash('sha256');
    const timers: NodeJS.Timeout[] = [];
    let bytes = 0;
    let done = false;
    const finish = (answer: () => CommandResult): void => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      resolve(answer());
    };
    const failed = (why: string) => (): CommandResult => ({ failed: why });
    const exited = (code: number | null): void => {
      finish(code === 0 ? () => ({ hash: hash.digest('hex') }) : failed('the command failed'));
    };
    const child = start(command, cwd, env);
    const stop = (why: string): void => {
      if (done) return;
      const ending = endTree(child, { platform: process.platform, spawn: cp.spawn, graceMs: GRACE_MS, settleMs: GRACE_MS, onGiveUp: () => {} });
      // The pipe closes when nothing of the tree holds it any more.
      child.once('close', ending.cancel);
      finish(failed(why));
    };
    timers.push(setTimeout(stop, timeoutMs, 'the command took too long'));
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxBytes) stop('the command printed too much');
      else if (!done) hash.update(chunk);
    });
    child.on('error', () => { finish(failed('the command could not start')); });
    // Something it left in the background may hold the pipe: answer shortly after the shell ends.
    child.on('exit', (code) => { timers.push(setTimeout(exited, PIPE_WAIT_MS, code)); });
    child.on('close', exited);
  });
}

export { runCommand };
export type { CommandLimits };
