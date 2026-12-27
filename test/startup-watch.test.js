// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Claude session that sits at a question it asks before it starts (src/main/app/startup-watch.ts), alone and as
// wireSessionPty follows its PTY: quiet without a title of its own, it waits for the user.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { watchStartup, STARTUP_QUIET_MS, STARTUP_WAITING } = require(srcPaths.file('src/main/app/startup-watch.ts'));
const { createWireSessionPty } = require(srcPaths.file('src/main/app/wire-session-pty.ts'));

const ASKED = ['terminal-notification', 's1', STARTUP_WAITING, 'attention'];
const ANSWERED = ['terminal-notification', 's1', '', 'answered'];
// What Claude Code 2.1.358 writes at its question: the dialog and its query for status records, and no title.
const DIALOG = '\x1b[?2004h Trust this folder? \x1b]7501;?\x07\x1b[c';

function watched(t, more = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const session = { _startup: {}, ...more };
  const deps = { emit: (...event) => events.push(event), log: { info() {} } };
  const output = () => watchStartup('s1', session, deps);
  return { session, events, output, wait: (ms) => t.mock.timers.tick(ms) };
}

test('a CLI quiet for long without having started waits for the user, told once', (t) => {
  const { session, events, output, wait } = watched(t);
  output();
  wait(STARTUP_QUIET_MS - 1);
  output();
  wait(STARTUP_QUIET_MS - 1);
  assert.deepEqual(events, [], 'each output starts the wait again');
  wait(1);
  assert.deepEqual(events, [ASKED]);
  assert.equal(session._needsAttention, true);
  output();
  wait(STARTUP_QUIET_MS);
  assert.deepEqual(events, [ASKED]);
});

test('when it starts after all, what was raised is taken back and the watch ends', (t) => {
  const { session, events, output, wait } = watched(t);
  output();
  wait(STARTUP_QUIET_MS);
  session._cliStarted = true;
  output();
  assert.deepEqual(events, [ASKED, ANSWERED]);
  assert.equal(session._needsAttention, false);
  assert.equal('_startup' in session, false);
  output();
  assert.equal(events.length, 2);
});

test('a question the CLI says itself is not taken back', (t) => {
  const { session, events, output, wait } = watched(t);
  output();
  wait(STARTUP_QUIET_MS);
  Object.assign(session, { _recordsHeard: true, _statusAttention: true });
  output();
  assert.deepEqual(events, [ASKED]);
  assert.equal(session._needsAttention, true);
});

test('any sign of a CLI at work, or its transcript, means that it has started', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const deps = { emit: (...event) => events.push(event), log: { info() {} } };
  for (const sign of [{ _cliStarted: true }, { _cliBusy: true }, { _recordsHeard: true }, { _progressBusy: false }, { pendingLaunch: {}, realSessionId: 'real' }]) {
    const session = { _startup: {}, ...sign };
    watchStartup('s1', session, deps);
    assert.equal('_startup' in session, false, JSON.stringify(sign));
  }
  t.mock.timers.tick(STARTUP_QUIET_MS);
  assert.deepEqual(events, []);
});

test('one that ended, or started with no more output, is not told of; a session that is not watched is left alone', (t) => {
  const { session, events, output, wait } = watched(t, { pendingLaunch: {} });
  output();
  session.exited = true;
  wait(STARTUP_QUIET_MS);
  session.exited = false;
  output();
  session.realSessionId = 'real';
  wait(STARTUP_QUIET_MS);
  watchStartup('s2', {}, { emit: (...event) => events.push(event), log: { info() {} } });
  assert.deepEqual(events, []);
});

function wire(more) {
  const events = [];
  let onData = null;
  const session = {
    pty: {
      onData: (fn) => {
        onData = fn;
      },
      onExit() {},
    },
    outputBuffer: [],
    outputBufferSize: 0,
    ...more,
  };
  const context = {
    ...require(srcPaths.file('cli-state')),
    progressBusyState: require(srcPaths.file('harnesses')).progressBusyState,
    emit: (channel, ...args) => {
      if (channel !== 'terminal-data') events.push([channel, ...args]);
    },
    log: { debug() {}, info() {}, warn() {}, error() {} },
    sendTerminalBusy() {},
    getCachedSession: () => null,
    notifyRendererProjectsChanged() {},
    terminalFanout: { feed() {} },
    MAX_BUFFER_SIZE: 1 << 20,
    activeSessions: new Map(),
  };
  Object.assign(context, createWireSessionPty({ data: () => context, exit: () => context, sessions: () => context.activeSessions }));
  context.wireSessionPty('s1', session, require(srcPaths.file('harnesses')).getHarness('claude'));
  return { feed: (data) => onData(data), events, session };
}

test('over a PTY: the dialog of a folder Claude does not trust is told of, and its title takes that back', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { feed, events, session } = wire({ _startup: {} });
  feed(DIALOG);
  t.mock.timers.tick(STARTUP_QUIET_MS);
  assert.deepEqual(events, [ASKED]);
  feed('\x1b]0;Claude Code\x07');
  assert.deepEqual(events, [ASKED, ANSWERED]);
  assert.equal(session._cliStarted, true);
});

test('over a PTY: a CLI that writes nothing is watched from the start, one that was adopted is not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const silent = wire({ _startup: {} });
  const adopted = wire({});
  t.mock.timers.tick(STARTUP_QUIET_MS);
  assert.deepEqual(silent.events, [ASKED]);
  assert.deepEqual(adopted.events, []);
});
