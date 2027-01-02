// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs a check may have to end: the command of a condition, which runs
// in a login shell as the user set it and of whose standard output only a hash is
// kept, and git asking a remote. Each runs as a tree of its own, so its limit,
// and the quit of the app, end what it started too.
import cp from 'child_process';
import crypto from 'crypto';
import type { Readable } from 'stream';
import { endTree, signalTree } from '../kill-tree';

interface CommandLimits {
  /** How long it may run. */
  timeoutMs?: number;
  /** How much it may print. */
  maxBytes?: number;
}

interface Program {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Its arguments are already quoted for cmd.exe. */
  verbatim?: boolean;
}

/** How it ended: its exit code, or why it was not waited for. */
type Ended = { code: number | null; why?: undefined } | { why: 'late' | 'loud' | 'unstarted'; code?: undefined };

type Child = cp.ChildProcessByStdio<null, Readable, null>;

/** The hash of what it printed, or why there is none. */
type CommandResult = { hash: string; failed?: undefined } | { failed: string; hash?: undefined };

const TIMEOUT_MS = 60_000;
const MAX_BYTES = 1024 * 1024;
/** How long after the signal to end it is forced, and how long its pipes are waited for once the program has ended. */
const GRACE_MS = 2000;
const PIPE_WAIT_MS = 1000;
const FAILURES = { late: 'the command took too long', loud: 'the command printed too much', unstarted: 'the command could not start' };

/** What ends each tree still there, for the quit. */
const running = new Set<() => void>();
let closing = false;

/** A taskkill that goes on when the app, on its way out, is gone. */
const outliving = (file: string, args: string[], options: cp.SpawnOptions): cp.ChildProcess => cp.spawn(file, args, { ...options, detached: true });

/** The shell and its arguments: the user's login shell, so their PATH is there, or cmd.exe. */
function shellOf(command: string, env: NodeJS.ProcessEnv): Pick<Program, 'file' | 'args' | 'verbatim'> {
  if (process.platform === 'win32') return { file: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', command], verbatim: true };
  return { file: env.SHELL || '/bin/sh', args: ['-lc', command] };
}

/** The program, started. */
function start({ file, args, cwd, env, verbatim }: Program): Child {
  return cp.spawn(file, args, {
    cwd,
    env,
    // What it says on stderr changes from run to run (warnings, progress): it is not part of the answer.
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsVerbatimArguments: verbatim,
    // Its own process group, so ending it ends what it started too.
    detached: process.platform !== 'win32',
  });
}

/** Holds the program to its limits, and says once how it ended. */
function follow(child: Child, { timeoutMs, maxBytes }: Required<CommandLimits>, onData: (chunk: Buffer) => void, resolve: (ended: Ended) => void): void {
  const timers: NodeJS.Timeout[] = [];
  let bytes = 0;
  let done = false;
  const settle = (): void => {
    done = true;
    timers.forEach(clearTimeout);
  };
  const finish = (ended: Ended): void => {
    if (done) return;
    settle();
    resolve(ended);
  };
  const stop = (why: 'late' | 'loud'): void => {
    if (done) return;
    const ending = endTree(child, { platform: process.platform, spawn: cp.spawn, graceMs: GRACE_MS, settleMs: GRACE_MS, onGiveUp: () => {} });
    // The pipe closes when nothing of the tree holds it any more.
    child.once('close', ending.cancel);
    finish({ why });
  };
  // The program ended and something it left in the background still holds the pipe: that goes too.
  const letGo = (code: number | null): void => {
    if (done) return;
    signalTree(child, 'SIGKILL', { platform: process.platform, spawn: cp.spawn });
    child.stdout.destroy();
    finish({ code });
  };
  // At the quit nobody is left to hear how it ended, and the database is closing: it never answers.
  const quit = (): void => {
    settle();
    signalTree(child, 'SIGKILL', { platform: process.platform, spawn: outliving });
  };
  running.add(quit);
  timers.push(setTimeout(stop, timeoutMs, 'late'));
  child.stdout.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > maxBytes) stop('loud');
    else if (!done) onData(chunk);
  });
  child.on('error', () => {
    finish({ why: 'unstarted' });
  });
  child.on('exit', (code) => {
    timers.push(setTimeout(letGo, PIPE_WAIT_MS, code));
  });
  child.on('close', (code) => {
    running.delete(quit);
    finish({ code });
  });
}

/** Runs the program; `onData` gets what it prints. It never rejects. */
function runTree(program: Program, limits: Required<CommandLimits>, onData: (chunk: Buffer) => void): Promise<Ended> {
  return new Promise((resolve) => {
    if (!closing) follow(start(program), limits, onData, resolve);
  });
}

/** Runs `command` in `cwd`. It never rejects. */
async function runCommand(command: string, cwd: string, env: NodeJS.ProcessEnv, { timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES }: CommandLimits = {}): Promise<CommandResult> {
  const hash = crypto.createHash('sha256');
  const ended = await runTree({ ...shellOf(command, env), cwd, env }, { timeoutMs, maxBytes }, (chunk) => {
    hash.update(chunk);
  });
  if (ended.why) return { failed: FAILURES[ended.why] };
  if (ended.code === 0) return { hash: hash.digest('hex') };
  // A command that a signal ended has no exit code.
  return { failed: ended.code === null ? 'the command failed' : `the command failed (exit code ${ended.code})` };
}

/** What a program that succeeds prints, or null when it fails or goes past a limit. */
async function outputOf(program: Program, { timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES }: CommandLimits = {}): Promise<string | null> {
  const chunks: Buffer[] = [];
  const ended = await runTree(program, { timeoutMs, maxBytes }, (chunk) => {
    chunks.push(chunk);
  });
  return ended.code === 0 ? Buffer.concat(chunks).toString('utf8') : null;
}

/** The app is closing: what still runs is ended, and nothing more starts. */
function stopPrograms(): void {
  closing = true;
  running.forEach((quit) => {
    quit();
  });
  running.clear();
}

export { runCommand, outputOf, stopPrograms };
export type { CommandLimits };
