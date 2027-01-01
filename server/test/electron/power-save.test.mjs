// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Keeping the computer awake with systemd-inhibit: held while the `cat` it runs reads, and nothing where there is none.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { powerSaveBlocker } from '../../src/electron/index.ts';

/** A PATH with a folder that has systemd-inhibit, or not; the spawned program is made up. */
function computer(t, { has = true, path: value } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-power-'));
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(folder, { recursive: true, force: true });
  });
  if (has) fs.writeFileSync(path.join(folder, 'systemd-inhibit'), '');
  if (value === null) delete process.env.PATH;
  else process.env.PATH = ['', folder].join(path.delimiter);
  const spawned = [];
  t.mock.method(childProcess, 'spawn', (program, args, options) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough() });
    spawned.push({ program, args, options, child });
    return child;
  });
  return { folder, spawned };
}

test('the computer is held awake until it is let go', (t) => {
  const { folder, spawned } = computer(t);
  const id = powerSaveBlocker.start('prevent-app-suspension');
  assert.equal(powerSaveBlocker.isStarted(id), true);
  const [{ program, args, options, child }] = spawned;
  assert.equal(program, path.join(folder, 'systemd-inhibit'));
  assert.deepEqual([args[0], args.at(-1)], ['--what=idle', 'cat']);
  assert.deepEqual(options.stdio, ['pipe', 'ignore', 'ignore']);
  assert.equal(child.stdin.writableEnded, false);
  powerSaveBlocker.stop(id);
  assert.equal(child.stdin.writableEnded, true);
  assert.equal(powerSaveBlocker.isStarted(id), false);
  // Letting go twice does nothing.
  powerSaveBlocker.stop(id);
});

test('a program that fails or refuses is not an error of this one', (t) => {
  const { spawned } = computer(t);
  const id = powerSaveBlocker.start();
  const [{ child }] = spawned;
  child.emit('error', new Error('ENOENT'));
  child.stdin.emit('error', new Error('EPIPE'));
  powerSaveBlocker.stop(id);
  assert.equal(powerSaveBlocker.isStarted(id), false);
});

test('where there is no systemd-inhibit nothing runs', (t) => {
  const none = computer(t, { has: false });
  powerSaveBlocker.stop(powerSaveBlocker.start());
  assert.deepEqual(none.spawned, []);
});

test('with no PATH nothing runs', (t) => {
  const none = computer(t, { path: null });
  powerSaveBlocker.stop(powerSaveBlocker.start());
  assert.deepEqual(none.spawned, []);
});
