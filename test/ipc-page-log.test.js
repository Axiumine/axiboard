// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's own errors in the app's log (ipc/page-log.ts): what is written for an entry, what a page cannot make
// it write (a size, a number in a minute), and that the shell's handlers bring it with them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { recorder } = require('../testing/ipc-recorder');

const pageLog = require(srcPaths.file('ipc/page-log'));

function rig(over = {}) {
  const rec = recorder();
  const lines = [];
  const clock = { at: 1_000_000 };
  const deps = {
    log: { warn: (...args) => lines.push(['warn', ...args]), error: (...args) => lines.push(['error', ...args]) },
    now: () => clock.at,
    ...over,
  };
  pageLog.register(rec.ipcMain, () => deps);
  return { rec, lines, clock };
}

test('an entry is one error line with its kind, its place and its message, and the stack under it', () => {
  const { rec, lines } = rig();
  rec.send('page-error', { kind: 'render', where: 'app.js:3:4', message: 'x is not a function', stack: 'at a\nat b' });
  rec.send('page-error', { kind: 'promise', message: 'refused' });
  assert.deepEqual(lines, [
    ['error', '[page] render (app.js:3:4): x is not a function\nat a\nat b'],
    ['error', '[page] promise: refused'],
  ]);
});

test('what is not an entry is dropped, and what is not text is cut out of one', () => {
  const { rec, lines } = rig();
  for (const bad of [undefined, null, 'text', 7]) rec.send('page-error', bad);
  assert.deepEqual(lines, []);
  rec.send('page-error', { kind: 'nonsense', message: { not: 'text' }, where: 5, stack: 9 });
  assert.deepEqual(lines, [['error', '[page] script: no message']]);
});

test('a message, a place and a stack are cut to a size', () => {
  const { rec, lines } = rig();
  rec.send('page-error', { kind: 'step', where: 'w'.repeat(500), message: 'm'.repeat(5000), stack: 's'.repeat(20_000) });
  const [, line] = lines[0];
  const [head, stack] = line.split('\n');
  assert.equal(stack.length, 4000);
  assert.equal(head, `[page] step (${'w'.repeat(200)}): ${'m'.repeat(1000)}`);
});

test('only twenty entries are kept in a minute, and the log says how many were left out once the minute is over', () => {
  const { rec, lines, clock } = rig();
  for (let i = 0; i < 25; i++) rec.send('page-error', { kind: 'script', message: `error ${i}` });
  assert.equal(lines.length, 20);
  clock.at += 59_000;
  rec.send('page-error', { kind: 'script', message: 'still the same minute' });
  assert.equal(lines.length, 20);
  clock.at += 1_000;
  rec.send('page-error', { kind: 'script', message: 'a new minute' });
  assert.deepEqual(lines.slice(20), [
    ['warn', '[page] 6 more errors from the page were left out'],
    ['error', '[page] script: a new minute'],
  ]);
  clock.at += 60_000;
  rec.send('page-error', { kind: 'script', message: 'nothing was left out this time' });
  assert.equal(lines.length, 23);
});

test('the shell handlers register it, with the real clock', () => {
  const rec = recorder();
  const lines = [];
  const deps = { log: { info() {}, warn() {}, error: (...args) => lines.push(args) }, shell: {}, path: {}, fs: {}, revealFile() {} };
  require(srcPaths.file('ipc/shell')).register(rec.ipcMain, () => deps);
  rec.send('page-error', { kind: 'script', message: 'boom' });
  assert.deepEqual(lines, [['[page] script: boom']]);
});
