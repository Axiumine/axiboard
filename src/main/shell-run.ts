// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-run.ts: runs a command through the user's login shell, the way a
// session's command is started, with the env files sourced first. Used by the
// prompt improver, the installers and the software factory.

import { spawn as spawnProcess } from 'child_process';
import type { ChildProcess, ChildProcessByStdio, SpawnOptions } from 'child_process';
import type { Readable, Writable } from 'stream';
import { narrowed } from '../common/narrow';
import { fieldsOf, messageOf } from '../common/unknown-values';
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
  /**
   * The command as the user would type it, in place of `binary` and `args`: the shell reads the program's name itself, so
   * an alias or a function of it counts, as when a session starts (open-terminal.ts). Never with a text from outside.
   */
  typed?: string;
  stdin?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  launch?: Launch | null | undefined;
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

interface ShellRunDeps {
  spawn?: Spawn;
  platform?: string;
  /** Hears of the process once there is one (low-priority.ts). */
  started?: (pid: number) => void;
}

const MAX_OUTPUT = 4 * 1024 * 1024;
const KILL_AFTER_MS = 2000;
const SETTLE_AFTER_MS = 2000;

const isText = (value: unknown): value is string => typeof value === 'string';
const isPiped = (child: unknown): child is PipedChild => !!(fieldsOf(child).stdin && fieldsOf(child).stdout && fieldsOf(child).stderr);
const notStarted = (why: unknown): ShellResult => ({ code: -1, stdout: '', stderr: messageOf(why), timedOut: false, cancelled: false });

/** How the command is started, with what is left out filled in; without a shell it cannot be. */
function launchOf(launch: Launch | null | undefined): Required<Launch> {
  const { shell, extraArgs = [], envFiles = [], accountPrefix = '' } = launch || {};
  return { shell: narrowed(shell, isText, 'a shell to run the command in'), extraArgs, envFiles, accountPrefix };
}

/** The shell of a run, and what it is given to run. */
function commandOf({ binary, args, typed, launch }: ShellRun): { shell: string; argv: string[] } {
  const { shell, extraArgs, envFiles, accountPrefix } = launchOf(launch);
  const isPosix = isPosixShell(shell);
  const before = isPosix ? `${envSourcePrefix(shell, envFiles)}${accountPrefix}` : '';
  const cmd = typed ?? `${isPosix ? 'exec ' : ''}${quoteArgvForShell(shell, [binary, ...args])}`;
  return { shell, argv: shellArgs(shell, before + cmd, extraArgs) };
}

function startIn({ cwd, env }: ShellRun, { shell, argv }: ReturnType<typeof commandOf>, { spawn, platform }: Required<Pick<ShellRunDeps, 'spawn' | 'platform'>>): ChildProcess {
  return spawn(shell, argv, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: platform !== 'win32', windowsHide: true });
}

/** What a run writes on its two streams, as it comes, up to MAX_OUTPUT each. */
function collected(child: PipedChild, onStdout: ShellRun['onStdout']): { stdout: string; stderr: string } {
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (d: Buffer | string) => {
    const text = String(d);
    if (output.stdout.length < MAX_OUTPUT) output.stdout += text;
    if (onStdout) onStdout(text);
  });
  child.stderr.on('data', (d: Buffer | string) => {
    if (output.stderr.length < MAX_OUTPUT) output.stderr += String(d);
  });
  return output;
}

/**
 * Runs `binary args` through the user's shell like a session's command:
 * `<shell> -l -i -c "<env files> exec <binary> <args>"`, the input on stdin.
 * Resolves `{ code, stdout, stderr, timedOut, cancelled }`; `onKill` gets a
 * function that stops the run (its whole process group on macOS and Linux).
 */
export function runThroughShell(spec: ShellRun, { spawn = spawnProcess, platform = process.platform, started: hear }: ShellRunDeps = {}): Promise<ShellResult> {
  const { stdin, timeoutMs, onKill, onStdout } = spec;
  return new Promise<ShellResult>((resolve) => {
    const command = commandOf(spec);
    let started: ChildProcess;
    try {
      started = startIn(spec, command, { spawn, platform });
    } catch (err) {
      resolve(notStarted(err));
      return;
    }
    if (started.pid) hear?.(started.pid);
    const child = started;
    if (!isPiped(child)) {
      // With too many files open there are no pipes, and why comes as an error.
      started.once('error', (err) => resolve(notStarted(err)));
      return;
    }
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
    const timer = timeoutMs !== undefined && timeoutMs > 0 ? setTimeout(() => kill('timeout'), timeoutMs) : null;
    if (onKill) onKill(() => kill('cancel'));
    const output = collected(child, onStdout);
    child.stdin.on('error', () => {}); // the CLI may exit before reading it all
    const finish = (code: number): void => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      ending?.cancel();
      resolve({ code, ...output, timedOut, cancelled });
    };
    child.on('error', (err: Error) => {
      output.stderr += `\n${err.message}`;
      finish(-1);
    });
    child.on('close', (code: number | null) => finish(code == null ? -1 : code));
    child.stdin.end(stdin || '');
  });
}
