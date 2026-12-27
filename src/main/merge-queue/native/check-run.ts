// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running one check of the queue: with sh, as the command is written, and on Windows with the command processor, as
// Axiboard runs the commands of the user. Stopped or out of time, it goes with everything it started.

import cp from 'child_process';
import type { ChildProcess, SpawnOptions } from 'child_process';
import { pathWithHomebrew } from '../../find-binary';
import { endTree, signalTree } from '../../kill-tree';
import { buildPtyEnv } from '../../pty-env';

const MAX_LOG_CHARS = 1024 * 1024;
const GRACE_MS = 3000;
/** How long a check that has ended may hold its output open, through something it left behind. */
const DRAINED_MS = 1000;
/** The variables that would change what git does in the check, and the other engine's. */
const DROPPED = /^(MQ_|GIT_MQ_|GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR)$)/;

type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

export interface CheckPrograms {
  platform: string;
  env: NodeJS.ProcessEnv;
  spawn: Spawn;
  graceMs: number;
  /** Hears of each check once it runs. */
  started?: (pid: number) => void;
}

export interface CheckRequest {
  command: string;
  cwd: string;
  timeoutMs: number;
  signal: AbortSignal | undefined;
}

export interface CheckResult {
  /** Null when a signal ended it. */
  code: number | null;
  timedOut: boolean;
  stopped: boolean;
  /** The end of its output. */
  log: string;
}

export const defaultPrograms = (platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): CheckPrograms => ({ platform, env, spawn: cp.spawn, graceMs: GRACE_MS });

function checkEnv({ env, platform }: CheckPrograms): Record<string, string | undefined> {
  const kept = Object.fromEntries(Object.entries(buildPtyEnv(env)).filter(([name]) => !DROPPED.test(name)));
  // On Windows the variable is Path, whatever its letters: a second one would hide it.
  const path = platform === 'win32' ? {} : { PATH: pathWithHomebrew(env.PATH ?? '') };
  return { ...kept, ...path, NO_COLOR: '1', FORCE_COLOR: '0', CLICOLOR: '0', GIT_TERMINAL_PROMPT: '0' };
}

function start(programs: CheckPrograms, { command, cwd }: CheckRequest): ChildProcess {
  const { platform, spawn, env } = programs;
  const windows = platform === 'win32';
  const file = windows ? (env.ComSpec ?? 'cmd.exe') : '/bin/sh';
  const args = windows ? ['/d', '/s', '/c', `"${command}"`] : ['-c', command];
  return spawn(file, args, {
    cwd,
    env: checkEnv(programs),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    windowsVerbatimArguments: windows,
    // Its own process group, so that it is stopped with all it started.
    detached: !windows,
  });
}

/** The checks running now. */
const running = new Map<ChildProcess, CheckPrograms>();

/** Ends every check still running, before it returns: at the quit nothing later would. */
export function endChecks(): void {
  for (const [child, { platform }] of running) {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- taskkill is a program of Windows
    if (platform === 'win32') cp.spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else signalTree(child, 'SIGKILL', { platform, spawn: cp.spawn });
  }
  running.clear();
}

/** What a started check says, and why it ended. */
function follow(child: ChildProcess, programs: CheckPrograms, request: CheckRequest): Promise<CheckResult> {
  return new Promise((resolve) => {
    const { platform, spawn, graceMs } = programs;
    const result: CheckResult = { code: null, timedOut: false, stopped: false, log: '' };
    let ending: { cancel: () => void } | null = null;
    let drained: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (drained) clearTimeout(drained);
      ending?.cancel();
      request.signal?.removeEventListener('abort', onAbort);
      running.delete(child);
      // What the check left running does not outlive it.
      if (platform !== 'win32') signalTree(child, 'SIGKILL', { platform, spawn });
      resolve(result);
    };
    const end = (why: 'timedOut' | 'stopped'): void => {
      result[why] = true;
      ending ??= endTree(child, { platform, spawn, graceMs, settleMs: graceMs, onGiveUp: finish });
    };
    const onAbort = (): void => end('stopped');
    const timer = setTimeout(end, request.timeoutMs, 'timedOut');
    const keep = (chunk: Buffer | string): void => {
      result.log = (result.log + String(chunk)).slice(-MAX_LOG_CHARS);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    child.on('error', (err: Error) => {
      keep(`\n${err.message}`);
      finish();
    });
    child.on('exit', (code) => {
      result.code = code;
      drained = setTimeout(finish, DRAINED_MS);
    });
    child.on('close', finish);
    request.signal?.addEventListener('abort', onAbort);
    if (request.signal?.aborted) onAbort();
  });
}

export function runCheck(programs: CheckPrograms, request: CheckRequest): Promise<CheckResult> {
  const child = start(programs, request);
  child.once('spawn', () => programs.started?.(Number(child.pid)));
  running.set(child, programs);
  return follow(child, programs, request);
}
