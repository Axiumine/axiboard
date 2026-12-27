// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running the git-mq program: which copy, with what environment, within a time and an output limit, and without a
// shell. Its checks run in process groups of their own, so stopping it means stopping everything it started.

import cp from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { findBinary, pathWithHomebrew } from '../find-binary';
import { endTree } from '../kill-tree';
import { locateCli } from '../locate-cli';
import { buildPtyEnv } from '../pty-env';
import { QueueError } from './engine';
import { bundledGitMq } from './git-mq-bundled';

/** The commit of git-mq the app is written for: its JSON is not a promise, the contract test is run against this one. */
export const GIT_MQ_REV = 'f77195b3d0d77eb9443562eae8894c0a2ec45974';

export const INSTALL_COMMAND = `cargo install --git https://github.com/stefanpenner/git-mq --rev ${GIT_MQ_REV} --locked`;

const MISSING = `git-mq is needed for the merge queue. Install it with "${INSTALL_COMMAND}".`;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const GRACE_MS = 3000;
/** The variables that would change what the program or its git does: a session's own, and the guards' way out. */
const DROPPED = /^(MQ_|GIT_MQ_|GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR)$)/;

export interface ProgramRequest {
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ProgramAnswer {
  stdout: string;
  stderr: string;
  code: number | null;
}

export type RunProgram = (args: string[], request: ProgramRequest) => Promise<ProgramAnswer>;

const cargoBin = (): string => path.join(os.homedir(), '.cargo', 'bin');

/**
 * AXIBOARD_GIT_MQ when it names a file, then the one in the app, then PATH (and Homebrew's folders), then ~/.cargo/bin;
 * null when none. The app's comes before an installed one: the JSON read is that of GIT_MQ_REV, which the app's is built
 * from, and `git-mq --version` says the same for every commit, so an installed one cannot be checked.
 */
export function locateGitMq(env: NodeJS.ProcessEnv = process.env): string | null {
  const finder = (name: string): string | null => findBinary(name, { pathEnv: [env.PATH || '', cargoBin()].join(path.delimiter) });
  const override = env.AXIBOARD_GIT_MQ && fs.existsSync(env.AXIBOARD_GIT_MQ) ? env.AXIBOARD_GIT_MQ : (bundledGitMq(env) ?? undefined);
  const found = locateCli('git-mq', { override, finder, resourcesPath: undefined, exists: fs.existsSync, platform: process.platform });
  return found ? found.path : null;
}

export function programEnv(source: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const kept = Object.entries(buildPtyEnv(source)).filter(([name]) => !DROPPED.test(name));
  return {
    ...Object.fromEntries(kept),
    PATH: pathWithHomebrew([source.PATH || '', cargoBin()].join(path.delimiter)),
    // The checks inherit these: their output ends up in a failure card.
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    CLICOLOR: '0',
    GIT_TERMINAL_PROMPT: '0',
  };
}

/** Every process below `root`, from `ps`. */
function descendantsOf(root: number): Promise<number[]> {
  return new Promise((resolve) => {
    cp.execFile('/bin/ps', ['-A', '-o', 'pid=,ppid='], { maxBuffer: MAX_OUTPUT_BYTES }, (_error, stdout) => {
      const rows = stdout.split('\n').map((line) => line.trim().split(/\s+/).map(Number));
      const found = [root];
      for (const parent of found) for (const [pid, ppid] of rows) if (pid && ppid === parent) found.push(pid);
      resolve(found.slice(1));
    });
  });
}

/** A signal to a process and, when it leads one, to its group. */
function signalOne(pid: number, signal: NodeJS.Signals): void {
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, signal);
    } catch {
      /* gone, or no group of its own */
    }
  }
}

/** Ends the program and what it started; `gaveUp` when something still holds its output. */
async function stopAll(child: cp.ChildProcess, graceMs: number, gaveUp: () => void): Promise<void> {
  const closed = new Promise<void>((resolve) => {
    child.once('close', () => resolve());
  });
  // Without a pid (it never started) there is nothing below it.
  const below = await descendantsOf(Number(child.pid));
  const signalBelow = (signal: NodeJS.Signals): void => {
    for (const pid of below) signalOne(pid, signal);
  };
  signalBelow('SIGTERM');
  const tree = endTree(child, { platform: process.platform, spawn: cp.spawn, graceMs, settleMs: graceMs, onGiveUp: gaveUp });
  const force = setTimeout(signalBelow, graceMs, 'SIGKILL');
  await closed;
  tree.cancel();
  clearTimeout(force);
  // What ignored the first signal does not outlive the run.
  signalBelow('SIGKILL');
}

/** The programs running now, by process id: each is the leader of its group. */
const running = new Set<number>();

/** `ps` while the app waits for it. */
function descendantsNow(roots: number[]): number[] {
  const rows = cp
    .spawnSync('/bin/ps', ['-A', '-o', 'pid=,ppid='], { maxBuffer: MAX_OUTPUT_BYTES, encoding: 'utf8' })
    .stdout.split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const found = [...roots];
  for (const parent of found) for (const [pid, ppid] of rows) if (pid && ppid === parent) found.push(pid);
  return found;
}

/** Ends every program still running and what it started, before it returns: at the quit nothing later would. */
export function endPrograms(waitMs = 200): void {
  if (!running.size) return;
  const all = descendantsNow([...running]);
  for (const pid of all) signalOne(pid, 'SIGTERM');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
  for (const pid of all) signalOne(pid, 'SIGKILL');
  running.clear();
}

/** What a running program says, and the one reason it was cut short. */
function collect(child: cp.ChildProcess, request: ProgramRequest, graceMs: number): Promise<ProgramAnswer> {
  return new Promise((resolve, reject) => {
    const out: Buffer[] = [];
    const errOut: Buffer[] = [];
    let size = 0;
    let failure: QueueError | null = null;
    const stop = (error: QueueError): void => {
      if (failure) return;
      failure = error;
      void stopAll(child, graceMs, () => reject(error));
    };
    const keep =
      (into: Buffer[]) =>
      (chunk: Buffer): void => {
        size += chunk.length;
        if (size > MAX_OUTPUT_BYTES) stop(new QueueError('failed', 'The merge queue answered with more data than the app reads.'));
        else into.push(chunk);
      };
    const onAbort = (): void => stop(new QueueError('stopped', 'The merge queue operation was stopped.'));
    const timer = setTimeout(() => stop(new QueueError('timeout', `The merge queue did not answer within ${Math.round(request.timeoutMs / 1000)} s.`)), request.timeoutMs);
    const done = (): void => {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
    };
    child.stdout?.on('data', keep(out));
    child.stderr?.on('data', keep(errOut));
    child.on('error', (error) => {
      done();
      reject(new QueueError('failed', `The merge queue could not start: ${error.message}`));
    });
    child.on('close', (code) => {
      done();
      if (failure) reject(failure);
      else resolve({ stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(errOut).toString('utf8'), code });
    });
    request.signal?.addEventListener('abort', onAbort);
  });
}

const isFolder = (folder: string): boolean => {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
};

/** The runner of the program found with `env` (process.env), which also gives it its environment; `started` hears of each run. */
export function createRunner({ env = process.env, graceMs = GRACE_MS, started }: { env?: NodeJS.ProcessEnv; graceMs?: number; started?: (pid: number) => void } = {}): RunProgram {
  return async (args, request) => {
    if (request.signal?.aborted) throw new QueueError('stopped', 'The merge queue operation was stopped.');
    // A folder that is not there would read as a missing program: spawn says ENOENT for both.
    if (!isFolder(request.cwd)) throw new QueueError('not-a-repo', 'This folder is not there.');
    const program = locateGitMq(env);
    if (!program) throw new QueueError('engine-missing', MISSING);
    const child = cp.spawn(program, args, { cwd: request.cwd, env: programEnv(env), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const { pid } = child;
    if (pid) {
      running.add(pid);
      started?.(pid);
      child.once('close', () => running.delete(pid));
    }
    return collect(child, request, graceMs);
  };
}
