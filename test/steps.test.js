// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/steps.ts: the start and the quit are lists of steps, each on its own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { attempt, runSteps, runStartup } = require(srcPaths.file('src/main/app/steps.ts'));
const { installCrashGuard, failStartup, startFailed } = require(srcPaths.file('src/main/app/crash-guard.ts'));

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

function logger() {
  const lines = [];
  return { lines, error: (...args) => lines.push(args) };
}

test('a step that throws is logged under its scope and name, and the others still run', () => {
  const log = logger();
  const ran = [];
  runSteps(log, 'quit', [
    [
      'first',
      () => {
        ran.push('first');
      },
    ],
    [
      'second',
      () => {
        throw new Error('broken');
      },
    ],
    [
      'third',
      () => {
        ran.push('third');
      },
    ],
  ]);
  assert.deepEqual(ran, ['first', 'third']);
  assert.equal(log.lines.length, 1);
  assert.equal(log.lines[0][0], '[quit] second failed');
  assert.equal(log.lines[0][1].message, 'broken');
});

test('a step whose promise rejects is logged when it does, and a promise that resolves is left alone', async () => {
  const log = logger();
  attempt(log, 'start', 'later', () => Promise.reject(new Error('late')));
  attempt(log, 'start', 'fine', () => Promise.resolve(1));
  attempt(log, 'start', 'plain', () => 5);
  attempt(log, 'start', 'nothing', () => null);
  assert.deepEqual(log.lines, []);
  await soon();
  assert.equal(log.lines.length, 1);
  assert.equal(log.lines[0][0], '[start] later failed');
});

function guard() {
  const proc = new EventEmitter();
  const seen = { exits: [], boxes: [] };
  installCrashGuard({
    process: proc,
    app: { exit: (code) => seen.exits.push(code), isReady: () => true, whenReady: () => Promise.resolve() },
    dialog: { showErrorBox: (...args) => seen.boxes.push(args) },
    log: { error() {} },
    logFile: () => '/log',
  });
  return { proc, seen };
}

test('the start runs every step, each on its own, and an error that nobody catches after it is only logged', () => {
  const { proc, seen } = guard();
  const log = logger();
  const ran = [];
  runStartup(
    log,
    [
      ['a', () => ran.push('a')],
      [
        'b',
        () => {
          throw new Error('b broke');
        },
      ],
      ['window', () => ran.push('window')],
      ['c', () => ran.push('c')],
    ],
    'window',
  );
  assert.deepEqual(ran, ['a', 'window', 'c']);
  assert.equal(log.lines[0][0], '[start] b failed');
  proc.emit('uncaughtException', new Error('after the start'));
  assert.deepEqual(seen.exits, []);
});

test('the essential step failing stops the start, goes to the crash guard and ends the app', () => {
  const { seen } = guard();
  const ran = [];
  const log = logger();
  runStartup(
    log,
    [
      ['a', () => ran.push('a')],
      [
        'window',
        () => {
          throw new Error('no display');
        },
      ],
      ['c', () => ran.push('c')],
    ],
    'window',
  );
  assert.deepEqual(ran, ['a'], 'no step after the window runs');
  assert.deepEqual(log.lines, [], 'the guard logs it, not the step');
  assert.equal(startFailed(), true);
  assert.deepEqual(seen.exits, [1]);
  assert.match(seen.boxes[0][1], /no display/);
});

test('a start that has failed already (main.ts did not load whole) runs no step', () => {
  const { seen } = guard();
  const ran = [];
  const failure = new Error('main.ts broke');
  failStartup(failure);
  runStartup(
    logger(),
    [
      ['a', () => ran.push('a')],
      ['window', () => ran.push('window')],
    ],
    'window',
  );
  assert.deepEqual(ran, []);
  assert.deepEqual(seen.exits, [1]);
});
