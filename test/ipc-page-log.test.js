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

test("an entry is one error line with its kind, its place, the error's name and its message, and the calls of its stack under it", () => {
  const { rec, lines } = rig();
  rec.send('page-error', { kind: 'render', where: 'app.js:3:4', message: 'x is not a function', stack: 'TypeError: x is not a function\n    at a (app.js:3:4)\n    at b (app.js:9:1)' });
  rec.send('page-error', { kind: 'promise', message: 'refused' });
  assert.deepEqual(lines, [
    ['error', '[page] render (app.js:3:4): TypeError: x is not a function\n    at a (app.js:3:4)\n    at b (app.js:9:1)'],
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

test('a message is cut to its first line and a size, a place to a size, and a stack to its calls and a size', () => {
  const { rec, lines } = rig();
  rec.send('page-error', { kind: 'step', where: `${'w'.repeat(500)}\nforged`, message: `${'m'.repeat(5000)}\nsecond line`, stack: `Error\n${'    at f (x.js:1:1)\n'.repeat(1000)}` });
  const [, line] = lines[0];
  const [head, ...frames] = line.split('\n');
  assert.equal(head, `[page] step (${'w'.repeat(200)}): Error: ${'m'.repeat(200)}`);
  assert.equal(frames.join('\n').length, 4000);
  assert.ok(frames.every((frame) => frame.startsWith('    at f (') || frame.length < 20));
});

test('the lines of a message that are not calls stay out of the stack, and an error with no name in its stack has none in the line', () => {
  const { rec, lines } = rig();
  rec.send('page-error', { kind: 'script', message: 'two\nlines', stack: 'Error: two\nlines\n  at not a frame\nat neither\n    at JSON.parse (<anonymous>)' });
  rec.send('page-error', { kind: 'script', message: 'a name only', stack: 'RangeError' });
  assert.deepEqual(lines, [
    ['error', '[page] script: Error: two\n    at JSON.parse (<anonymous>)'],
    ['error', '[page] script: RangeError: a name only'],
  ]);
});

test('a JSON error does not carry the text it could not parse into the log: not in its message and not in its stack', () => {
  const { rec, lines } = rig();
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- made-up text that the test proves never reaches the log
  const secret = 'the private text of a chat';
  for (const source of [secret, `${'x'.repeat(100)}@${'y'.repeat(100)}`, `{"a": 1,\n "apikey": ${secret}, "b": 2}`, `"${secret}" "quoted"`]) {
    let error;
    try {
      JSON.parse(source);
    } catch (caught) {
      error = caught;
    }
    rec.send('page-error', { kind: 'promise', message: error.message, stack: error.stack });
  }
  assert.equal(lines.length, 4);
  for (const [, line] of lines) {
    assert.doesNotMatch(line, /private text|apikey|xxxx|yyyy|quoted|"/);
    assert.match(line, /^\[page] promise: SyntaxError: .*(<source left out> is not valid JSON|JSON)/);
    assert.match(line, /\n {4}at JSON\.parse \(<anonymous>\)/);
  }
  assert.match(lines[0][1], /^\[page] promise: SyntaxError: Unexpected token 'h', <source left out> is not valid JSON\n/);
});

test('a message with a quote and no JSON source is kept as it is', () => {
  const { rec, lines } = rig();
  rec.send('page-error', { kind: 'script', message: 'it said "no" and failed' });
  rec.send('page-error', { kind: 'script', message: 'is not valid JSON, and a "later" quote' });
  assert.deepEqual(lines, [
    ['error', '[page] script: it said "no" and failed'],
    ['error', '[page] script: is not valid JSON, and a "later" quote'],
  ]);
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

test('a system clock set back does not stop the log: the minute is measured by the monotonic clock', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 });
  let monotonic = 5_000_000;
  t.mock.method(performance, 'now', () => monotonic);
  const rec = recorder();
  const lines = [];
  const deps = { log: { warn: (...args) => lines.push(['warn', ...args]), error: (...args) => lines.push(['error', ...args]) } };
  pageLog.register(rec.ipcMain, () => deps);
  for (let i = 0; i < 21; i++) rec.send('page-error', { kind: 'script', message: `error ${i}` });
  assert.equal(lines.length, 20);
  // A minute and a second go by while the system clock is set back an hour.
  monotonic += 61_000;
  t.mock.timers.setTime(1_700_000_000_000 - 3_600_000);
  rec.send('page-error', { kind: 'script', message: 'a new minute' });
  assert.deepEqual(lines.slice(20), [
    ['warn', '[page] 1 more errors from the page were left out'],
    ['error', '[page] script: a new minute'],
  ]);
});

test('the shell handlers register it, with the real clock', () => {
  const rec = recorder();
  const lines = [];
  const deps = { log: { info() {}, warn() {}, error: (...args) => lines.push(args) }, shell: {}, path: {}, fs: {}, revealFile() {} };
  require(srcPaths.file('ipc/shell')).register(rec.ipcMain, () => deps);
  rec.send('page-error', { kind: 'script', message: 'boom' });
  assert.deepEqual(lines, [['[page] script: boom']]);
});
