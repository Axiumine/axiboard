// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The console of the worker threads: the log of the data folder, never the screen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { logFileOf, ownFolder } from '../../src/engine/log-file.ts';
import { console as threads } from '../../src/engine/worker-console.ts';

function setup(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-worker-'));
  const had = process.env.AXIBOARD_DATA_DIR;
  process.env.AXIBOARD_DATA_DIR = made;
  t.after(() => {
    if (had === undefined) delete process.env.AXIBOARD_DATA_DIR;
    else process.env.AXIBOARD_DATA_DIR = had;
    fs.rmSync(made, { recursive: true, force: true });
  });
  return made;
}

test('what a thread writes to its console goes to the log, with its level', (t) => {
  const data = setup(t);
  assert.equal(ownFolder(data), path.join(data, 'server'));
  fs.mkdirSync(path.dirname(logFileOf(data)), { recursive: true });
  const levels = { log: 'info', info: 'info', warn: 'warn', error: 'error', debug: 'debug', trace: 'debug' };
  for (const method of Object.keys(levels)) threads[method]('%s happened', method);
  const lines = fs.readFileSync(logFileOf(data), 'utf8').trim().split('\n');
  assert.equal(lines.length, 6);
  for (const [at, [method, level]] of Object.entries(levels).entries()) assert.ok(lines[at].endsWith(`[${level}] [worker] ${method} happened`), lines[at]);
});

test('with no log folder, or no data folder named, nothing is thrown', (t) => {
  setup(t);
  threads.log('nowhere to go');
  delete process.env.AXIBOARD_DATA_DIR;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  fs.mkdirSync(path.dirname(logFileOf(path.join(home, '.axiboard'))), { recursive: true });
  threads.warn('at home');
  assert.match(fs.readFileSync(logFileOf(path.join(home, '.axiboard')), 'utf8'), /at home/);
});
