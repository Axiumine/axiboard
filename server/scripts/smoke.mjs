#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Smoke test of a packed Axiboard Server: with no display, in a pseudo terminal (util-linux `script`), it starts, draws
// its first screen, is stopped with SIGTERM and gives the terminal back as it took it. It needs `ps`, as the program's
// Processes view does.
//
//   <root>/node/bin/node scripts/smoke.mjs <root>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const ENTER_ALTERNATE = '\u001b[?1049h';
const LEAVE_ALTERNATE = '\u001b[?1049l';

/** The text on a screen, without the sequences that place and colour it. */
export const plain = (output) => stripVTControlCharacters(output);

/**
 * The shell's first screen is up: on the alternate screen, with the first row of its side bar. The product's name alone
 * is not enough: the path in the stack trace of a crash holds it too.
 */
export const drawn = (output) => output.includes(ENTER_ALTERNATE) && /≡\s*Axiboard/.test(plain(output.slice(output.indexOf(ENTER_ALTERNATE))));

/** A line of a stack trace, as Node prints an error that ends it. */
const isFrame = (line) => line.startsWith('at ') && /:\d+:\d+\)?$/.test(line);

/** What `stty -g` printed: before the start and after the exit. A line of at least eleven hexadecimal fields. */
const settings = (output) =>
  plain(output)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[0-9a-f:]+$/.test(line) && line.split(':').length > 10);

/** A view that failed, or an error printed: the first screen is up, but the program is not well. */
function crashes(text) {
  const found = [];
  if (/This\s*view\s*failed/.test(text)) found.push('a view of the first screen failed');
  if (text.split('\n').some((line) => isFrame(line.trim()))) found.push('it printed a stack trace');
  return found;
}

/** What is wrong with the whole run, or an empty list. */
export function faults(output) {
  const found = [];
  if (!output.includes('exit=0')) found.push('it did not exit with status 0');
  if (output.lastIndexOf(LEAVE_ALTERNATE) < output.lastIndexOf(ENTER_ALTERNATE)) found.push('it did not leave the alternate screen');
  const [before, after] = settings(output);
  if (before === undefined || before !== after) found.push('the terminal was not given back as it was');
  return [...found, ...crashes(plain(output))];
}

/** The processes whose command line has `entry`, or names something in it. */
export function processesOf(entry, proc = '/proc') {
  return fs.readdirSync(proc).filter((name) => {
    if (!/^\d+$/.test(name)) return false;
    try {
      return fs
        .readFileSync(path.join(proc, name, 'cmdline'), 'utf8')
        .split('\0')
        .some((one) => one === entry || one.startsWith(`${entry}/`));
    } catch {
      return false;
    }
  });
}

/** Whether a program of that name is on the PATH. */
const onPath = (name, env) => (env.PATH ?? '').split(path.delimiter).some((folder) => fs.existsSync(path.join(folder, name)));

/** Waits until `done()` or fails with `what`. */
export async function until(done, what, { limit = 60_000, step = 200, pause = sleep, now = Date.now } = {}) {
  const deadline = now() + limit;
  while (!done()) {
    if (now() >= deadline) throw new Error(what);
    await pause(step);
  }
}

/** The environment of a server over SSH: no display, a home and a data folder of its own. */
export function environment(home, env = process.env) {
  const own = { ...env, HOME: home, AXIBOARD_DATA_DIR: path.join(home, 'data'), TERM: 'xterm-256color', SHELL: '/bin/sh' };
  delete own.DISPLAY;
  delete own.WAYLAND_DISPLAY;
  delete own.XDG_SESSION_TYPE;
  return own;
}

/** `script` running the launcher between two readings of the terminal's settings; what it shows is kept. */
function inTerminal(launcher, home, spawnIt) {
  const command = `stty rows 40 cols 120; stty -g; '${launcher}'; echo "exit=$?"; stty -g`;
  const terminal = spawnIt('script', ['-qfec', command, '/dev/null'], { env: environment(home), stdio: ['pipe', 'pipe', 'pipe'] });
  const seen = { output: '', ended: false };
  for (const stream of [terminal.stdout, terminal.stderr]) stream.on('data', (chunk) => (seen.output += chunk));
  terminal.on('close', () => (seen.ended = true));
  return { terminal, seen };
}

/** The first screen, then SIGTERM, then what the whole run shows; throws what is wrong. */
async function startAndStop({ seen }, signal, { settleMs, limits }) {
  await until(() => seen.ended || drawn(seen.output), 'no first screen', limits);
  await sleep(settleMs);
  if (seen.ended) throw new Error('it ended by itself');
  signal('SIGTERM');
  await until(() => seen.ended, 'it did not stop on SIGTERM', limits);
  const found = faults(seen.output);
  if (found.length) throw new Error(found.join('; '));
}

/** Runs the test on the packed folder `root`; rejects with what went wrong and what was on the screen. */
export async function smoke(root, { spawnIt = spawn, find = processesOf, kill = process.kill.bind(process), settleMs = 3000, limits = {}, env = process.env } = {}) {
  if (!onPath('ps', env)) throw new Error('smoke: ps is missing: the Processes view needs it (install procps)');
  // The launcher follows links, so the process is found by the real path. A folder that is not there stops here.
  const real = fs.realpathSync(root);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-smoke-'));
  const signalAll = (what, name) => {
    for (const pid of find(what)) kill(Number(pid), name);
  };
  const entry = path.join(real, 'app', 'dist', 'out', 'tui', 'index.mjs');
  const run = inTerminal(path.join(real, 'bin', 'axiboard-server'), home, spawnIt);
  try {
    await startAndStop(run, (name) => signalAll(entry, name), { settleMs, limits });
  } catch (error) {
    signalAll(entry, 'SIGKILL');
    run.terminal.kill('SIGKILL');
    throw new Error(`smoke: ${error.message}\n--- screen ---\n${plain(run.seen.output).slice(-4000)}`, { cause: error });
  } finally {
    // herdr-core keeps its sessions when the program stops: the one of this home must not outlive the test.
    signalAll(home, 'SIGKILL');
    fs.rmSync(home, { recursive: true, force: true });
  }
}

/** The command: the folder given, or this one. Answers the exit status, and prints what is wrong. */
export async function main(argv, { run = smoke, log = console.log, err = console.error } = {}) {
  try {
    await run(path.resolve(argv[0] ?? '.'));
  } catch (error) {
    err(error);
    return 1;
  }
  log('smoke: it starts, draws, stops on SIGTERM and gives the terminal back');
  return 0;
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
