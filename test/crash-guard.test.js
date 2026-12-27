// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/crash-guard.ts: an error nobody caught is logged with its stack and the app goes on, also while it
// starts, and one that repeats does not fill the log. A start that fails (main.ts does not load, the main window cannot
// be made) ends the app with a box that says what failed and where the log is: at once when the app is ready, else
// when it is, and the app exits even when ready never comes.
const srcPaths = require('../testing/paths');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { installCrashGuard, failStartup, startFailed, StartupProblem } = require(srcPaths.file('src/main/app/crash-guard.ts'));

function setup({ boxThrows = false, logFileThrows = false, realClock = false, ready = true } = {}) {
  const proc = new EventEmitter();
  const seen = { lines: [], boxes: [], exits: [] };
  let clock = 1000;
  let becomeReady = () => {};
  const readiness = new Promise((resolve) => {
    becomeReady = resolve;
  });
  const fail = installCrashGuard({
    process: proc,
    app: { exit: (code) => seen.exits.push(code), isReady: () => ready, whenReady: () => readiness },
    dialog: {
      showErrorBox: (title, text) => {
        if (boxThrows) {
          throw new Error('no display');
        }
        seen.boxes.push([title, text]);
      },
    },
    log: { error: (...args) => seen.lines.push(args) },
    logFile: () => {
      if (logFileThrows) {
        throw new Error('no log');
      }
      return '/logs/main.log';
    },
    ...(realClock ? {} : { now: () => clock }),
  });
  return {
    proc,
    seen,
    fail,
    becomeReady,
    tick: (ms) => {
      clock += ms;
    },
  };
}

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

// First on purpose: the guard keeps where a failed start goes, and nothing has installed one yet.
test('without a guard, a failed start goes up to whoever started it', () => {
  assert.equal(startFailed(), false);
  assert.throws(() => failStartup(new Error('no display')), /no display/);
});

test('an error nobody caught while the app starts is logged and the start goes on', () => {
  const { proc, seen } = setup();
  const err = new Error('Cannot find module x\n    at a (b.js:1:1)');
  proc.emit('uncaughtException', err);
  proc.emit('unhandledRejection', 'plain words');
  assert.deepEqual(seen.exits, []);
  assert.deepEqual(seen.boxes, []);
  assert.equal(startFailed(), false);
  assert.deepEqual(seen.lines, [
    ['[main] uncaught error', err],
    ['[main] uncaught error', 'plain words'],
  ]);
});

test('a start that fails ends the app with a box that says what failed and where the log is', () => {
  const { seen, fail } = setup();
  fail(new Error('Cannot find module x\n    at a (b.js:1:1)'));
  assert.equal(startFailed(), true);
  assert.deepEqual(seen.exits, [1]);
  assert.equal(seen.boxes.length, 1);
  assert.equal(seen.boxes[0][0], 'Axiboard could not start');
  assert.equal(seen.boxes[0][1], 'Axiboard hit an error while it was starting and cannot go on.\n\nCannot find module x\n\nThe log has the details: /logs/main.log');
  assert.equal(seen.lines[0][0], '[startup] Axiboard hit an error while it was starting and cannot go on.\n\nCannot find module x');
  assert.equal(seen.lines[1][0], '[startup]');
  assert.match(seen.lines[1][1].stack, /Cannot find module x/);
});

test('a start that fails with something that is no Error says it too', () => {
  const { seen, fail } = setup();
  fail('plain words');
  assert.match(seen.boxes[0][1], /\n\nplain words\n\n/);
});

test('a start that fails goes where the guard sends it, from anywhere', () => {
  const { seen } = setup();
  failStartup(new Error('no display'));
  assert.deepEqual(seen.exits, [1]);
  assert.match(seen.boxes[0][1], /\n\nno display\n\n/);
});

test('before the app is ready the box waits for it, the log is written at once and the app exits after the box', async () => {
  const { seen, fail, becomeReady } = setup({ ready: false });
  fail(new Error('too early'));
  assert.equal(startFailed(), true);
  assert.equal(seen.lines[0][0], '[startup] Axiboard hit an error while it was starting and cannot go on.\n\ntoo early');
  assert.deepEqual(seen.boxes, [], 'a box before ready would only reach stderr');
  assert.deepEqual(seen.exits, []);
  becomeReady();
  await soon();
  assert.equal(seen.boxes.length, 1);
  assert.match(seen.boxes[0][1], /too early[\s\S]*\/logs\/main\.log/);
  assert.deepEqual(seen.exits, [1]);
});

test('a ready that never comes does not keep the app: it exits without waiting longer, and once', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const { seen, fail, becomeReady } = setup({ ready: false });
  fail(new Error('stuck'));
  mock.timers.tick(14_999);
  assert.deepEqual(seen.exits, []);
  mock.timers.tick(1);
  assert.deepEqual(seen.exits, [1]);
  assert.equal(seen.boxes.length, 1);
  becomeReady();
  await soon();
  assert.deepEqual(seen.exits, [1], 'a late ready adds nothing');
  assert.equal(seen.boxes.length, 1);
});

test('a problem that is written for the user is shown as it is, and the box shows only once', () => {
  const { proc, seen, fail } = setup();
  const problem = new StartupProblem('The database could not be opened.\nFile: /data/axiboard.db', new Error('SQLITE_CORRUPT'));
  assert.equal(problem.name, 'StartupProblem');
  assert.equal(problem.cause.message, 'SQLITE_CORRUPT');
  fail(problem);
  fail(new Error('and another'));
  proc.emit('uncaughtException', new Error('and a third'));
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
  const err = new Error('late');
  proc.emit('uncaughtException', err);
  proc.emit('unhandledRejection', 'a string');
  assert.deepEqual(seen.exits, []);
  assert.deepEqual(seen.boxes, []);
  assert.deepEqual(seen.lines, [
    ['[main] uncaught error', err],
    ['[main] uncaught error', 'a string'],
  ]);
});

test('an error that repeats is logged once a minute, with how many times it was left out', () => {
  const { proc, seen, tick } = setup();
  const again = () => {
    const err = new Error('loop');
    err.stack = 'Error: loop\n    at tick (a.js:1:1)';
    return err;
  };
  for (let i = 0; i < 5; i += 1) {
    proc.emit('uncaughtException', again());
    tick(1000);
  }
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

test('installing the guard starts again: the earlier start that failed is forgotten', () => {
  const first = setup({ realClock: true });
  first.proc.emit('uncaughtException', new Error('same'));
  first.proc.emit('uncaughtException', new Error('same'));
  assert.equal(first.seen.lines.length, 2, 'the same error twice in a row from two lines is two errors');
  first.fail(new Error('first failed'));
  assert.equal(startFailed(), true);
  const second = setup();
  assert.equal(startFailed(), false);
  second.fail(new Error('second failed'));
  assert.deepEqual(second.seen.exits, [1]);
  assert.deepEqual(first.seen.exits, [1]);
});
