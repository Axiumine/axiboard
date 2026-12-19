// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-run.ts: runs a command through the user's login shell, the way a
// session's command is started, with the env files sourced first. Used by the
// prompt improver, the installers and the software factory.

import { spawn as spawnProcess } from 'child_process';
import type { ChildProcess, ChildProcessByStdio, SpawnOptions } from 'child_process';
import type { Readable, Writable } from 'stream';
import type { RunSpec } from './prompt-improver-runners';
import { shellArgs, quoteArgvForShell, envSourcePrefix, isPosixShell } from './shell-profiles';
import { endTree } from './kill-tree';

/** How a session's command is started: its shell, the shell's extra arguments and the env files sourced first. */
export interface Launch {
  shell?: string;
  extraArgs?: string[];
  envFiles?: string[];
  /** Sets the session's Claude account, after the files (shell-profiles.ts claudeAccountPrefix). */
  accountPrefix?: string;
}

/** One run through the shell. */
export interface ShellRun extends Omit<RunSpec, 'env'> {
  stdin?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  launch?: Launch | null;
  onKill?: (kill: () => void) => void;
  /** Called with each chunk of stdout, as text, besides it being collected. */
  onStdout?: (chunk: string) => void;
}

export interface ShellResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}

/** The child of a spawn whose three streams are pipes, as the stdio option says. */
type PipedChild = ChildProcessByStdio<Writable, Readable, Readable>;

type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

const MAX_OUTPUT = 4 * 1024 * 1024;
const KILL_AFTER_MS = 2000;
const SETTLE_AFTER_MS = 2000;

/**
 * Runs `binary args` through the user's shell like a session's command:
 * `<shell> -l -i -c "<env files> exec <binary> <args>"`, the input on stdin.
 * Resolves `{ code, stdout, stderr, timedOut, cancelled }`; `onKill` gets a
 * function that stops the run (its whole process group on macOS and Linux).
 */
export function runThroughShell(spec: ShellRun, deps: { spawn?: Spawn; platform?: string } = {}): Promise<ShellResult> {
  const { spawn = spawnProcess, platform = process.platform } = deps;
  const { binary, args, stdin, cwd, env, timeoutMs, onKill, onStdout } = spec;
  const { shell, extraArgs = [], envFiles = [], accountPrefix = '' } = spec.launch || {};
  return new Promise<ShellResult>((resolve) => {
    let cmd = quoteArgvForShell(shell as string, [binary, ...args]);
    if (isPosixShell(shell)) cmd = `${envSourcePrefix(shell as string, envFiles)}${accountPrefix}exec ${cmd}`;
    let child: PipedChild;
    try {
      child = spawn(shell as string, shellArgs(shell as string, cmd, extraArgs), {
        cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: platform !== 'win32', windowsHide: true,
      }) as PipedChild;
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: (err as Error).message, timedOut: false, cancelled: false });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let cancelled = false;
    let done = false;
    let ending: { cancel: () => void } | null = null;
    const kill = (why: 'timeout' | 'cancel'): void => {
      if (done) return;
      if (why === 'timeout') timedOut = true;
      else cancelled = true;
      // The whole tree: the CLI is not the shell. A tree that keeps its pipes after SIGKILL does not keep the run.
      if (!ending) ending = endTree(child, { platform, spawn, graceMs: KILL_AFTER_MS, settleMs: SETTLE_AFTER_MS, onGiveUp: () => finish(-1) });
    };
    const timer = (timeoutMs as number) > 0 ? setTimeout(() => kill('timeout'), timeoutMs) : null;
    if (onKill) onKill(() => kill('cancel'));
    child.stdout.on('data', (d: Buffer | string) => {
      const text = String(d);
      if (stdout.length < MAX_OUTPUT) stdout += text;
      if (onStdout) onStdout(text);
    });
    child.stderr.on('data', (d: Buffer | string) => { if (stderr.length < MAX_OUTPUT) stderr += String(d); });
    child.stdin.on('error', () => {}); // the CLI may exit before reading it all
    const finish = (code: number): void => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      ending?.cancel();
      resolve({ code, stdout, stderr, timedOut, cancelled });
    };
    child.on('error', (err: Error) => { stderr += `\n${err.message}`; finish(-1); });
    child.on('close', (code: number | null) => finish(code == null ? -1 : code));
    child.stdin.end(stdin || '');
  });
}
