// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/crash-guard.ts: an error nobody caught ends the app while it starts, with a box that says what failed
// and where the log is; once it has started, the error is logged with its stack and the app goes on, and one that
// repeats does not fill the log.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { installCrashGuard, startupDone, StartupProblem } = require(srcPaths.file('src/main/app/crash-guard.ts'));

function setup({ boxThrows = false, logFileThrows = false, realClock = false } = {}) {
  const proc = new EventEmitter();
  const seen = { lines: [], boxes: [], exits: [] };
  let clock = 1000;
  const fail = installCrashGuard({
    process: proc,
    app: { exit: (code) => seen.exits.push(code) },
    dialog: {
      showErrorBox: (title, text) => {
        if (boxThrows) { throw new Error('no display'); }
        seen.boxes.push([title, text]);
      },
    },
    log: { error: (...args) => seen.lines.push(args) },
    logFile: () => {
      if (logFileThrows) { throw new Error('no log'); }
      return '/logs/main.log';
    },
    ...(realClock ? {} : { now: () => clock }),
  });
  return { proc, seen, fail, tick: (ms) => { clock += ms; } };
}

test('while the app starts, an error ends it with a box that says what failed and where the log is', () => {
  const { proc, seen } = setup();
  proc.emit('uncaughtException', new Error('Cannot find module x\n    at a (b.js:1:1)'));
  assert.deepEqual(seen.exits, [1]);
  assert.equal(seen.boxes.length, 1);
  assert.equal(seen.boxes[0][0], 'Axiboard could not start');
  assert.equal(seen.boxes[0][1], 'Axiboard hit an error while it was starting and cannot go on.\n\nCannot find module x\n\nThe log has the details: /logs/main.log');
  assert.equal(seen.lines[0][0], '[startup] Axiboard hit an error while it was starting and cannot go on.\n\nCannot find module x');
  assert.equal(seen.lines[1][0], '[startup]');
  assert.match(seen.lines[1][1].stack, /Cannot find module x/);
});

test('a rejection nobody handled is the same while it starts, also when it is no Error', () => {
  const { proc, seen } = setup();
  proc.emit('unhandledRejection', 'plain words');
  assert.deepEqual(seen.exits, [1]);
  assert.match(seen.boxes[0][1], /\n\nplain words\n\n/);
});

test('a problem that is written for the user is shown as it is, and the box shows only once', () => {
  const { proc, seen, fail } = setup();
  const problem = new StartupProblem('The database could not be opened.\nFile: /data/axiboard.db', new Error('SQLITE_CORRUPT'));
  assert.equal(problem.name, 'StartupProblem');
  assert.equal(problem.cause.message, 'SQLITE_CORRUPT');
  fail(problem);
  proc.emit('uncaughtException', new Error('and another'));
  assert.deepEqual(seen.exits, [1]);
  assert.equal(seen.boxes.length, 1);
  assert.equal(seen.boxes[0][1], 'The database could not be opened.\nFile: /data/axiboard.db\n\nThe log has the details: /logs/main.log');
  assert.equal(seen.lines[0][0], '[startup] The database could not be opened.\nFile: /data/axiboard.db');
});

test('the app exits even when the box cannot be shown or the log folder is not known', () => {
  const { fail, seen } = setup({ boxThrows: true, logFileThrows: true });
  fail(new Error('x'));
  assert.deepEqual(seen.exits, [1]);
  assert.equal(seen.boxes.length, 0);
  assert.equal(seen.lines.at(-1)[0], '[startup] the error box did not open');
});

test('the log folder is named in the box when it is not known', () => {
  const { fail, seen } = setup({ logFileThrows: true });
  fail(new Error('x'));
  assert.match(seen.boxes[0][1], /The log has the details: the log folder of the app$/);
});

test('once started, an error is logged with its stack and the app goes on', () => {
  const { proc, seen } = setup();
  startupDone();
  const err = new Error('late');
  proc.emit('uncaughtException', err);
  proc.emit('unhandledRejection', 'a string');
  assert.deepEqual(seen.exits, []);
  assert.deepEqual(seen.boxes, []);
  assert.deepEqual(seen.lines, [['[main] uncaught error', err], ['[main] uncaught error', 'a string']]);
});

test('an error that repeats is logged once a minute, with how many times it was left out', () => {
  const { proc, seen, tick } = setup();
  startupDone();
  const again = () => { const err = new Error('loop'); err.stack = 'Error: loop\n    at tick (a.js:1:1)'; return err; };
  for (let i = 0; i < 5; i += 1) { proc.emit('uncaughtException', again()); tick(1000); }
  assert.equal(seen.lines.length, 1);
  tick(60_000);
  proc.emit('uncaughtException', again());
  assert.equal(seen.lines.length, 3);
  assert.equal(seen.lines[1][0], '[main] the error below came 4 more times and was not logged each time');
  tick(60_000);
  proc.emit('uncaughtException', again());
  assert.equal(seen.lines.length, 4, 'nothing was left out this time, so nothing is said');
});

test('different errors are all logged, and only the last few dozen are remembered', () => {
  const { proc, seen } = setup();
  startupDone();
  const make = (message) => new Error(message); // from one line, so that the message alone tells them apart
  for (let i = 0; i < 60; i += 1) proc.emit('uncaughtException', make(`error ${i}`));
  assert.equal(seen.lines.length, 60);
  proc.emit('uncaughtException', make('error 0'));
  assert.equal(seen.lines.length, 61, 'forgotten by now');
  proc.emit('uncaughtException', make('error 59'));
  assert.equal(seen.lines.length, 61, 'still remembered');
  proc.emit('uncaughtException', Object.assign(new Error('no stack'), { stack: undefined }));
  proc.emit('uncaughtException', Object.assign(new Error('one line'), { stack: 'Error: one line' }));
  assert.equal(seen.lines.length, 63);
});

test('installing the guard starts the counting again: an error is fatal until startupDone', () => {
  const first = setup({ realClock: true });
  startupDone();
  first.proc.emit('uncaughtException', new Error('same'));
  first.proc.emit('uncaughtException', new Error('same'));
  assert.equal(first.seen.lines.length, 2, 'the same error twice in a row from two lines is two errors');
  const second = setup();
  second.proc.emit('uncaughtException', new Error('again'));
  assert.deepEqual(second.seen.exits, [1]);
  assert.deepEqual(first.seen.exits, []);
});
