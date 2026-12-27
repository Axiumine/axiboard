// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two lsp modules that wait on the computer: the login shell that is
// asked for its PATH (lsp/locate.ts), which may hang on a rc file, and the
// walk of a folder that git does not list (lsp/detect.ts), which may be huge.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');

const { loginPath, readLoginPath, MARK } = require(srcPaths.file('lsp/locate'));
const { walkFiles, MAX_DIRS } = require(srcPaths.file('lsp/detect'));

// --- the login shell ---

test('the login shell is killed, not asked to stop, when it takes too long', async () => {
  let options;
  const run = (program, args, given, callback) => {
    options = given;
    callback(null, `${MARK}/a:/b${MARK}`);
  };
  assert.equal(await readLoginPath({ shell: '/bin/sh', run, platform: 'linux' }), '/a:/b');
  assert.equal(options.killSignal, 'SIGKILL');
  assert.equal(options.timeout, 5000);
});

test('the PATH of the login shell is null when a program of its rc file keeps the pipes after the shell is killed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const answer = readLoginPath({ shell: '/bin/sh', run: () => {}, platform: 'linux' });
  t.mock.timers.tick(5999);
  let settled = false;
  answer.then(() => {
    settled = true;
  });
  return Promise.resolve()
    .then(() => {
      assert.equal(settled, false, 'still inside the grace');
      t.mock.timers.tick(1);
      return answer;
    })
    .then((value) => assert.equal(value, null));
});

test('a login shell that gave no PATH is asked again after a minute, and one that gave it is asked once', { skip: process.platform === 'win32' }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const asked = [];
  let answer = null;
  t.mock.method(childProcess, 'execFile', (program, args, options, callback) => {
    asked.push(program);
    callback(answer ? null : new Error('timed out'), answer ? `${MARK}${answer}${MARK}` : '');
  });
  const original = process.env.SHELL;
  process.env.SHELL = '/bin/sh';
  t.after(() => {
    if (original === undefined) delete process.env.SHELL;
    else process.env.SHELL = original;
  });
  assert.equal(await loginPath(), null);
  assert.equal(await loginPath(), null);
  assert.equal(asked.length, 1, 'a failed answer is kept for a while');
  t.mock.timers.tick(59_000);
  assert.equal(await loginPath(), null);
  assert.equal(asked.length, 1);
  answer = '/login/bin';
  t.mock.timers.tick(1_000);
  assert.equal(await loginPath(), '/login/bin');
  assert.equal(asked.length, 2);
  t.mock.timers.tick(10 * 60_000);
  assert.equal(await loginPath(), '/login/bin');
  assert.equal(asked.length, 2, 'the PATH that was read stays');
});

// --- the walk of a folder ---

const dirEntry = (name) => ({ name, isDirectory: () => true, isFile: () => false });

test('the walk of a folder reads no more than MAX_DIRS folders, and lets the app run between them', async (t) => {
  let reads = 0;
  let turnedAtLastRead = false;
  let turned = false;
  setImmediate(() => {
    turned = true;
  });
  t.mock.method(fs, 'readdirSync', (dir) => {
    reads++;
    turnedAtLastRead = turned;
    return dir === '/wide' ? Array.from({ length: MAX_DIRS + 100 }, (_, i) => dirEntry(`d${i}`)) : [];
  });
  assert.deepEqual(await walkFiles('/wide'), []);
  assert.equal(reads, MAX_DIRS);
  assert.equal(turnedAtLastRead, true, 'the event loop ran before the last folder was read');
});

test('the walk of a folder stops when it has taken too long', async (t) => {
  let reads = 0;
  t.mock.method(fs, 'readdirSync', (dir) => {
    reads++;
    return dir === '/slow' ? Array.from({ length: 50 }, (_, i) => dirEntry(`d${i}`)) : [];
  });
  let clock = 0;
  assert.deepEqual(await walkFiles('/slow', { now: () => (clock += 1000) }), []);
  assert.equal(reads, 3, 'the folder and two of the folders in it');
});
