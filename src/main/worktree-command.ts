// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands the user set to run after creating a worktree or before removing one.

import cp from 'child_process';
import type { ChildProcessByStdio } from 'child_process';
import type { Readable } from 'stream';
import { withEnvFiles } from './command-env-files';
import { requireProjectWorktree } from './worktree-repos';
import { given, messageOf, settingsFor } from './worktree-state';
import type { GitWorktree, RepositoryContext, UserCommandResult } from './worktree-types';

const HOOK_TIMEOUT_MS = 15 * 60 * 1000;
const HOOK_OUTPUT_MAX = 4000;
const HOOK_KILL_GRACE_MS = 3000;
const HOOK_PIPE_WAIT_MS = 500;

export function hookEnv(context: RepositoryContext, worktree: GitWorktree): Record<string, string> {
  return {
    AXIBOARD_WORKTREE: worktree.path,
    AXIBOARD_MAIN_WORKTREE: context.mainPath,
    AXIBOARD_BRANCH: worktree.branch || '',
  };
}

/** The shell that runs `command`, as a login one so the user's PATH is there. */
function shellCommand(command: string, cwd: string, mainPath: string | undefined): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', command] };
  const file = process.env.SHELL || '/bin/sh';
  return { file, args: ['-lc', withEnvFiles(given.db, file, command, { folder: cwd, mainPath })] };
}

/** Signals the command and what its shell started (its process group); on Windows, the command alone. */
function signalGroup(child: ChildProcessByStdio<null, Readable, Readable>, name: NodeJS.Signals, isWindows: boolean): void {
  try {
    if (isWindows) child.kill();
    else process.kill(-Number(child.pid), name);
  } catch {
    /* gone already */
  }
}

/**
 * Run a command the user set, in a login shell so their PATH (npm, pnpm…) is
 * there even when the app was opened from the Dock. Resolves with
 * { ok, code, timedOut, output } where output is the last few thousand
 * characters of stdout and stderr together.
 */
export function runUserCommand(command: string, cwd: string, extraEnv: Record<string, string> = {}, { timeoutMs = HOOK_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<UserCommandResult> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    const { file, args } = shellCommand(command, cwd, extraEnv.AXIBOARD_MAIN_WORKTREE);
    let output = '';
    let timedOut = false;
    let settled = false;
    const timers: NodeJS.Timeout[] = [];
    const finish = (result: { ok: boolean; code: number | null }) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      resolve({ ...result, timedOut, output: output.trim() });
    };
    let child: ChildProcessByStdio<null, Readable, Readable>;
    try {
      // Its own process group, so a timeout stops what the shell started too.
      child = cp.spawn(file, args, { cwd, env: { ...given.commandEnv(), ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'], windowsVerbatimArguments: isWindows, detached: !isWindows });
    } catch (err) {
      resolve({ ok: false, code: null, timedOut: false, output: messageOf(err) });
      return;
    }
    const signal = (name: NodeJS.Signals) => signalGroup(child, name, isWindows);
    const keep = (chunk: Buffer | string) => {
      output = (output + chunk.toString()).slice(-HOOK_OUTPUT_MAX);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    timers.push(
      setTimeout(() => {
        timedOut = true;
        signal('SIGTERM');
        // A command that ignores SIGTERM is killed, and the caller is answered
        // either way: a dialog must never wait on it forever.
        timers.push(setTimeout(() => signal('SIGKILL'), HOOK_KILL_GRACE_MS));
        timers.push(setTimeout(() => finish({ ok: false, code: null }), HOOK_KILL_GRACE_MS + HOOK_PIPE_WAIT_MS));
      }, timeoutMs),
    );
    child.on('error', (err: Error) => {
      output += `\n${err.message}`;
      finish({ ok: false, code: null });
    });
    // Something left in the background may hold the pipes open: answer shortly after the exit, not when they close.
    child.on('exit', (code: number | null) => {
      timers.push(setTimeout(() => finish({ ok: code === 0 && !timedOut, code }), HOOK_PIPE_WAIT_MS));
    });
    child.on('close', (code: number | null) => finish({ ok: code === 0 && !timedOut, code }));
  });
}

function whyFailed(result: UserCommandResult): string {
  if (result.timedOut) return 'timed out';
  return result.code === null ? 'could not start' : `exited with code ${result.code}`;
}

export function hookFailure(label: string, result: UserCommandResult): string {
  return `The ${label} command ${whyFailed(result)}`;
}

/** Run the post-create command in a worktree the tab just made. */
export async function runPostCreate(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  const command = settingsFor(projectId).postCreateCmd;
  if (!command) return { ok: true, skipped: true };
  const result = await runUserCommand(command, context.worktree.path, hookEnv(context, context.worktree));
  if (!result.ok) return { error: hookFailure('post-create', result), output: result.output };
  return { ok: true, output: result.output };
}
