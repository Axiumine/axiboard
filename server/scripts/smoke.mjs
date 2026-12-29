#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Smoke test of a packed Axiboard Server: with no display, in a pseudo terminal (util-linux `script`), it starts, draws
// its first screen, is stopped with SIGTERM and gives the terminal back as it took it.
//
//   <root>/node/bin/node scripts/smoke.mjs <root>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ENTER_ALTERNATE = '\u001b[?1049h';
const LEAVE_ALTERNATE = '\u001b[?1049l';
// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- the escape sequences of a terminal
const SEQUENCES = /\u001b(\[[0-9;:?<>=]*[ -/]*[@-~]|\][^\u0007\u001b]*(\u0007|\u001b\\)|[()][A-Z0-9]|.)/g;

/** The text on a screen, without the sequences that place and colour it. */
export const plain = (output) => output.replace(SEQUENCES, ' ');

/** The first screen is up: on the alternate screen, with the product's name on it. */
export const drawn = (output) => output.includes(ENTER_ALTERNATE) && /Axiboard/.test(plain(output.slice(output.indexOf(ENTER_ALTERNATE))));

/** What `stty -g` printed: before the start and after the exit. */
const settings = (output) =>
  plain(output)
    .match(/^\s*(?:[0-9a-f]+:){10,}[0-9a-f]*/gm)
    ?.map((line) => line.trim()) ?? [];

/** What is wrong with the whole run, or an empty list. */
export function faults(output) {
  const found = [];
  if (!output.includes('exit=0')) found.push('it did not exit with status 0');
  if (output.lastIndexOf(LEAVE_ALTERNATE) < output.lastIndexOf(ENTER_ALTERNATE)) found.push('it did not leave the alternate screen');
  const [before, after] = settings(output);
  if (before === undefined || before !== after) found.push('the terminal was not given back as it was');
  return found;
}

/** The processes whose command line has `entry`. */
export function processesOf(entry, proc = '/proc') {
  return fs.readdirSync(proc).filter((name) => {
    if (!/^\d+$/.test(name)) return false;
    try {
      return fs
        .readFileSync(path.join(proc, name, 'cmdline'), 'utf8')
        .split('\0')
        .includes(entry);
    } catch {
      return false;
    }
  });
}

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
  const { DISPLAY: _display, WAYLAND_DISPLAY: _wayland, XDG_SESSION_TYPE: _session, ...rest } = env;
  return { ...rest, HOME: home, AXIBOARD_DATA_DIR: path.join(home, 'data'), TERM: 'xterm-256color', SHELL: '/bin/sh' };
}

/** `script` running the launcher between two readings of the terminal's settings. */
function inTerminal(launcher, home, spawnIt) {
  const command = `stty rows 40 cols 120; stty -g; '${launcher}'; echo "exit=$?"; stty -g`;
  return spawnIt('script', ['-qfec', command, '/dev/null'], { env: environment(home), stdio: ['pipe', 'pipe', 'pipe'] });
}

/** Runs the test on the packed folder `root`; rejects with what went wrong and what was on the screen. */
export async function smoke(root, { spawnIt = spawn, find = processesOf, kill = process.kill.bind(process), settleMs = 3000, limits = {} } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-smoke-'));
  // The launcher follows links, so the process is found by the real path.
  const real = fs.realpathSync(root);
  const entry = path.join(real, 'app', 'dist', 'out', 'tui', 'index.mjs');
  let output = '';
  let ended = false;
  const terminal = inTerminal(path.join(real, 'bin', 'axiboard-server'), home, spawnIt);
  for (const stream of [terminal.stdout, terminal.stderr]) stream.on('data', (chunk) => (output += chunk));
  terminal.on('close', () => (ended = true));
  try {
    await until(() => ended || drawn(output), 'no first screen', limits);
    await sleep(settleMs);
    if (ended) throw new Error('it ended by itself');
    for (const pid of find(entry)) kill(Number(pid), 'SIGTERM');
    await until(() => ended, 'it did not stop on SIGTERM', limits);
    const found = faults(output);
    if (found.length) throw new Error(found.join('; '));
  } catch (error) {
    for (const pid of find(entry)) kill(Number(pid), 'SIGKILL');
    terminal.kill('SIGKILL');
    throw new Error(`smoke: ${error.message}\n--- screen ---\n${plain(output).slice(-4000)}`, { cause: error });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

/** The command: the folder given, or this one. */
export async function main(argv, { run = smoke, log = console.log } = {}) {
  await run(path.resolve(argv[0] ?? '.'));
  log('smoke: it starts, draws, stops on SIGTERM and gives the terminal back');
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
