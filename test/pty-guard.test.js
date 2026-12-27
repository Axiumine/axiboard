// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A program that has just ended makes node-pty throw on write and resize. Whoever types into a session or
// sizes it (a window, a phone, a squad) must never let that reach the main process as an uncaught exception.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recorder } = require('../testing/ipc-recorder');

const { writePty, resizePty } = require(srcPaths.file('src/main/app/pty-guard.ts'));
const { register: registerTerminals } = require(srcPaths.file('src/main/ipc/terminals.ts'));
const { register: registerSize } = require(srcPaths.file('src/main/app/terminal-size.ts'));
const { createRemoteTerminals, createTypeIntoSession } = require(srcPaths.file('src/main/app/terminal-io.ts'));

/** A PTY that works until `ends()`, then throws as node-pty does. */
function dyingPty() {
  const seen = [];
  let over = false;
  const refuse = () => {
    if (over) throw new Error('ioctl(2) failed, EBADF');
  };
  return {
    seen,
    ends: () => {
      over = true;
    },
    write: (data) => {
      refuse();
      seen.push(['write', data]);
    },
    resize: (cols, rows) => {
      refuse();
      seen.push(['resize', cols, rows]);
    },
  };
}

/** What is said on the console while `run` goes. */
function warned(t, run) {
  const said = [];
  t.mock.method(console, 'warn', (...args) => said.push(args.join(' ')));
  run();
  return said;
}

test('a write or a resize that works says nothing and tells so', (t) => {
  const pty = dyingPty();
  const said = warned(t, () => {
    assert.equal(writePty({ pty }, 'ls\r'), true);
    assert.equal(resizePty({ pty }, 100, 30), true);
  });
  assert.deepEqual(pty.seen, [
    ['write', 'ls\r'],
    ['resize', 100, 30],
  ]);
  assert.deepEqual(said, []);
});

test('a PTY whose program has ended refuses without throwing: it says why, once for each call', (t) => {
  const pty = dyingPty();
  pty.ends();
  const results = [];
  const said = warned(t, () => {
    results.push(writePty({ pty }, 'x'), resizePty({ pty }, 80, 24));
  });
  assert.deepEqual(results, [false, false]);
  assert.equal(said.length, 2);
  assert.match(said[0], /write failed.*EBADF/);
  assert.match(said[1], /resize failed.*EBADF/);
});

test('typing into a session that has just ended is not an uncaught exception, and the squad is not told of it', (t) => {
  const rec = recorder();
  const typed = [];
  const pty = dyingPty();
  const activeSessions = new Map([['s1', { pty }]]);
  registerTerminals(rec.ipcMain, { activeSessions, sessionsReady: Promise.resolve(), squadDelivery: { onUserInput: (id, data) => typed.push([id, data]) }, terminalEngineStatus: null });
  rec.send('terminal-input', 's1', 'a');
  pty.ends();
  const said = warned(t, () => rec.send('terminal-input', 's1', 'b'));
  assert.deepEqual([pty.seen, typed], [[['write', 'a']], [['s1', 'a']]]);
  assert.equal(said.length, 1);
});

test('a window that sizes a session that has just ended throws nothing, whatever the step, and a plain terminal still lets go of its buffer', (t) => {
  const rec = recorder();
  const timers = [];
  const pty = dyingPty();
  const agent = { pty, firstResize: true };
  const plain = { pty, isPlainTerminal: true };
  const activeSessions = new Map([
    ['agent', agent],
    ['plain', plain],
  ]);
  registerSize(rec.ipcMain, () => ({
    activeSessions,
    sessionWindows: { mayControl: () => true },
    terminalFanout: { resized() {} },
    setTimeout: (fn) => timers.push(fn),
  }));
  pty.ends();
  const said = warned(t, () => {
    rec.send('terminal-resize', 'plain', 90, 20);
    rec.send('terminal-resize', 'agent', 80, 24);
    for (const fn of timers.splice(0)) fn();
  });
  assert.equal(plain._suppressBuffer, false, 'the release after the resize still runs');
  assert.equal(agent.firstResize, false);
  assert.equal(timers.length, 0, 'no second step after the first shake step is refused');
  assert.equal(said.length, 3, 'the two resizes and the first shake step');
});

test('the shake after the first resize is made a column wider and back when the PTY lives', () => {
  const rec = recorder();
  const timers = [];
  const pty = dyingPty();
  registerSize(rec.ipcMain, () => ({
    activeSessions: new Map([['a', { pty, firstResize: true }]]),
    sessionWindows: { mayControl: () => true },
    terminalFanout: { resized() {} },
    setTimeout: (fn) => timers.push(fn),
  }));
  rec.send('terminal-resize', 'a', 80, 24);
  timers.shift()();
  timers.shift()();
  assert.deepEqual(pty.seen, [
    ['resize', 80, 24],
    ['resize', 81, 24],
    ['resize', 80, 24],
  ]);
});

test('what a phone or a squad does to a session that has just ended throws nothing either', (t) => {
  const pty = dyingPty();
  const resized = [];
  const activeSessions = new Map([['s1', { pty, desktopSize: { cols: 100, rows: 40 }, remoteFit: 'phone' }]]);
  const context = { activeSessions, terminalFanout: { resized: (_session, cols, rows) => resized.push([cols, rows]) } };
  const { resizeForRemote, releaseRemoteFit } = createRemoteTerminals(() => context);
  const { typeIntoSession } = createTypeIntoSession(() => context);
  pty.ends();
  const said = warned(t, () => {
    typeIntoSession('s1', 'wake up\r');
    resizeForRemote(activeSessions.get('s1'), 60, 20);
    assert.deepEqual({ ...releaseRemoteFit(activeSessions.get('s1'), 'phone') }, { cols: 100, rows: 40 });
  });
  assert.deepEqual(
    resized,
    [
      [60, 20],
      [100, 40],
    ],
    'the other phones are told all the same',
  );
  assert.equal(said.length, 3);
});
