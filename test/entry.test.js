// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/entry.ts: what runs before main.ts loads. The single-instance lock comes first, so that a second launch
// loads nothing (main.ts opens and migrates the database), and a start that fails ends with the guard's box.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');

const { runEntry } = require(srcPaths.file('src/main/app/entry.ts'));

const realDataDir = process.env.AXIBOARD_DATA_DIR;
afterEach(() => {
  if (realDataDir === undefined) delete process.env.AXIBOARD_DATA_DIR;
  else process.env.AXIBOARD_DATA_DIR = realDataDir;
});

function setup({ lock = true, argv = ['/opt/axiboard'], loadFails = null, app: over = {}, holdData } = {}) {
  const steps = [];
  const proc = Object.assign(new EventEmitter(), { argv });
  const app = {
    name: 'axiboard',
    isPackaged: false,
    getName: () => 'axiboard',
    getVersion: () => '1.2.3',
    getPath: () => '/data',
    exit: (code) => steps.push(['exit', code]),
    isReady: () => true,
    whenReady: () => Promise.resolve(),
    quit: () => steps.push(['quit']),
    setPath: (name, value) => steps.push(['setPath', name, value]),
    requestSingleInstanceLock: () => {
      steps.push(['lock']);
      return lock;
    },
    ...over,
  };
  const boxes = [];
  const logs = [];
  const dialog = { showErrorBox: (...args) => boxes.push(args) };
  const log = { error: (...args) => logs.push(args), transports: { file: { getFile: () => ({ path: '/logs/main.log' }) } } };
  const loadMain = () => {
    steps.push(['main']);
    if (loadFails) throw loadFails;
  };
  runEntry({ app, dialog, log, process: proc, loadMain, holdData });
  return { steps, proc, boxes, logs };
}

test('the data folder, then the lock, then main.ts', () => {
  process.env.AXIBOARD_DATA_DIR = path.join(path.sep, 'tmp', 'axiboard-entry');
  const { steps } = setup();
  assert.deepEqual(steps, [['setPath', 'userData', path.join(path.sep, 'tmp', 'axiboard-entry', 'electron')], ['lock'], ['main']]);
});

test('the signal that opens the inspector of Node opens nothing in an installed app, from its first step', () => {
  assert.equal(setup({ app: { isPackaged: true } }).proc.listenerCount('SIGUSR1'), 1);
  assert.equal(setup({ app: { isPackaged: true }, argv: ['/opt/axiboard', '--version'] }).proc.listenerCount('SIGUSR1'), 1);
  const { proc, steps } = setup({ app: { isPackaged: true } });
  const before = steps.length;
  proc.emit('SIGUSR1');
  assert.equal(steps.length, before);
  // Whoever works on the app may want it.
  assert.equal(setup().proc.listenerCount('SIGUSR1'), 0);
});

test('a second launch quits at the lock and loads nothing more', () => {
  process.env.AXIBOARD_DATA_DIR = path.join(path.sep, 'tmp', 'axiboard-entry');
  const { steps } = setup({ lock: false });
  assert.deepEqual(
    steps.map(([name]) => name),
    ['setPath', 'lock', 'quit'],
  );
});

test('--version answers and exits before the lock: it is no second launch', () => {
  const written = [];
  const fs = require('node:fs');
  const original = fs.writeSync;
  fs.writeSync = (fd, text) => {
    written.push([fd, text]);
    return text.length;
  };
  try {
    const { steps } = setup({ argv: ['/opt/axiboard', '--version'] });
    assert.deepEqual(steps, [['exit', 0]]);
  } finally {
    fs.writeSync = original;
  }
  assert.deepEqual(written, [[1, '1.2.3\n']]);
});

test('a step that throws before main.ts is a start that failed too: the box says so, and the app does not stay hidden', () => {
  process.env.AXIBOARD_DATA_DIR = path.join(path.sep, 'tmp', 'axiboard-entry');
  const { boxes, steps } = setup({
    app: {
      setPath: () => {
        throw new Error('Failed to set path');
      },
    },
  });
  assert.equal(boxes.length, 1);
  assert.match(boxes[0].join(' '), /Failed to set path/);
  assert.deepEqual(
    steps.map(([name]) => name),
    ['exit'],
  );
});

test('errors nobody catches are handled from the first step on: logged, and the start goes on', () => {
  const { proc, boxes, logs, steps } = setup();
  proc.emit('uncaughtException', new Error('early'));
  assert.deepEqual(boxes, []);
  assert.equal(logs[0][0], '[main] uncaught error');
  assert.equal(
    steps.some(([name]) => name === 'exit'),
    false,
  );
});

test('main.ts failing to load is a start that failed: the box says so, and the app exits', () => {
  const failure = Object.assign(new Error('boom'), { name: 'Error' });
  const { steps, boxes, logs } = setup({ loadFails: failure });
  assert.deepEqual(steps.at(-1), ['exit', 1]);
  assert.equal(boxes[0][0], 'Axiboard could not start');
  assert.match(boxes[0][1], /boom[\s\S]*\/logs\/main\.log/);
  assert.equal(logs.length, 2);
});

test('the data folder is taken after the lock: when Axiboard Server has it, the box says so and main.ts is not loaded', async () => {
  delete process.env.AXIBOARD_DATA_DIR;
  const free = setup({ holdData: () => null });
  assert.deepEqual(free.steps, [['lock'], ['main']]);
  const held = setup({ holdData: () => 'Axiboard Server (process 7) is using the data folder /data.' });
  await Promise.resolve();
  assert.deepEqual(held.steps, [['lock'], ['exit', 1]]);
  assert.match(held.boxes[0][1], /^Axiboard Server \(process 7\) is using the data folder \/data\./);
});
