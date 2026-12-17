// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/steps.ts: the start and the quit are lists of steps, each on its own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { attempt, runSteps, runStartup } = require(srcPaths.file('src/main/app/steps.ts'));
const { installCrashGuard } = require(srcPaths.file('src/main/app/crash-guard.ts'));

const soon = () => new Promise(resolve => { setImmediate(resolve); });

function logger() {
  const lines = [];
  return { lines, error: (...args) => lines.push(args) };
}

test('a step that throws is logged under its scope and name, and the others still run', () => {
  const log = logger();
  const ran = [];
  runSteps(log, 'quit', [
    ['first', () => { ran.push('first'); }],
    ['second', () => { throw new Error('broken'); }],
    ['third', () => { ran.push('third'); }],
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

test('the start runs every step, and counts as done after them: an error then is only logged', () => {
  const proc = new EventEmitter();
  const seen = { exits: [], lines: [] };
  installCrashGuard({
    process: proc, app: { exit: (code) => seen.exits.push(code) }, dialog: { showErrorBox() {} },
    log: { error: (...args) => seen.lines.push(args) }, logFile: () => '/log',
  });
  const log = logger();
  const ran = [];
  runStartup(log, [['a', () => ran.push('a')], ['b', () => { throw new Error('b broke'); }], ['window', () => ran.push('window')], ['c', () => ran.push('c')]], 'window');
  assert.deepEqual(ran, ['a', 'window', 'c']);
  assert.equal(log.lines[0][0], '[start] b failed');
  proc.emit('uncaughtException', new Error('after the start'));
  assert.deepEqual(seen.exits, []);
});

test('the essential step failing stops the start and is thrown, and the start is not done', () => {
  const proc = new EventEmitter();
  const seen = { exits: [] };
  installCrashGuard({
    process: proc, app: { exit: (code) => seen.exits.push(code) }, dialog: { showErrorBox() {} },
    log: { error() {} }, logFile: () => '/log',
  });
  const ran = [];
  assert.throws(() => runStartup(logger(), [['a', () => ran.push('a')], ['window', () => { throw new Error('no display'); }], ['c', () => ran.push('c')]], 'window'), /no display/);
  assert.deepEqual(ran, ['a']);
  proc.emit('uncaughtException', new Error('still starting'));
  assert.deepEqual(seen.exits, [1]);
});
