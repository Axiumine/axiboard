// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/terminal-size.ts: the resize and close messages of a terminal, with the shaking resize of a new agent.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { register } = require(srcPaths.file('src/main/app/terminal-size.ts'));

function setup(over = {}) {
  const handlers = new Map();
  const sessions = new Map();
  const resizes = [];
  const fanned = [];
  const timers = [];
  const controls = [];
  register({ on: (channel, fn) => handlers.set(channel, fn) }, () => ({
    activeSessions: sessions,
    sessionWindows: {
      mayControl: (session, sender) => {
        controls.push(sender);
        return over.allowed !== false;
      },
    },
    terminalFanout: { resized: (session, cols, rows) => fanned.push([cols, rows]) },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
  }));
  const add = (id, extra = {}) => {
    const session = {
      pty: {
        resize: (cols, rows) => {
          resizes.push([id, cols, rows]);
          if (extra.failOn === resizes.length) throw new Error('pty closed');
        },
      },
      ...extra,
    };
    sessions.set(id, session);
    return session;
  };
  return { handlers, sessions, resizes, fanned, timers, controls, add };
}

test('a resize reaches the pty and the other clients, and records the desktop size', () => {
  const s = setup();
  const session = s.add('a1', { firstResize: false });
  s.handlers.get('terminal-resize')({ sender: 'win' }, 'a1', 100, 30);
  assert.deepEqual(s.resizes, [['a1', 100, 30]]);
  assert.deepEqual(s.fanned, [[100, 30]]);
  assert.deepEqual(session.desktopSize, { cols: 100, rows: 30 });
  assert.deepEqual(s.controls, ['win']);
  assert.deepEqual(s.timers, [], 'no shaking for an agent that has been resized before');
});

test('the first resize of an agent is shaken once, a column wider and back, to make it redraw', () => {
  const s = setup();
  const session = s.add('a1', { firstResize: true });
  s.handlers.get('terminal-resize')(null, 'a1', 80, 24);
  assert.equal(session.firstResize, false);
  assert.deepEqual(s.controls, [null], 'a remote call has no sender');
  assert.equal(s.timers.length, 1);
  assert.equal(s.timers[0].ms, 50);
  s.timers[0].fn();
  assert.deepEqual(s.resizes.at(-1), ['a1', 81, 24]);
  assert.equal(s.timers[1].ms, 50);
  s.timers[1].fn();
  assert.deepEqual(s.resizes.at(-1), ['a1', 80, 24]);
  s.handlers.get('terminal-resize')(null, 'a1', 80, 24);
  assert.equal(s.timers.length, 2, 'only the first resize is shaken');
});

test('a CLI the user added is shaken as the known ones, where a shell is not', () => {
  const s = setup();
  s.add('mine', { firstResize: true, isPlainTerminal: true, otherCli: { id: 'mine', name: 'Mine' } });
  s.add('shell', { firstResize: true, isPlainTerminal: true });
  s.handlers.get('terminal-resize')({}, 'mine', 80, 24);
  assert.equal(s.timers.length, 1);
  assert.equal(s.sessions.get('mine')._suppressBuffer, undefined, 'what it draws is kept');
  s.handlers.get('terminal-resize')({}, 'shell', 80, 24);
  assert.equal(s.sessions.get('mine').firstResize, false);
  assert.equal(
    s.timers.some(({ ms }, index) => index > 0 && ms === 50),
    false,
    'no shake for the shell',
  );
});

test('a pty that is gone while the shake runs is let be', () => {
  const first = setup();
  first.add('a1', { firstResize: true, failOn: 2 });
  first.handlers.get('terminal-resize')({}, 'a1', 80, 24);
  assert.doesNotThrow(() => first.timers[0].fn());
  assert.equal(first.timers.length, 1, 'no second step after the failure');

  const second = setup();
  second.add('a1', { firstResize: true, failOn: 3 });
  second.handlers.get('terminal-resize')({}, 'a1', 80, 24);
  second.timers[0].fn();
  assert.doesNotThrow(() => second.timers[1].fn());
});

test('a plain terminal holds back the buffer while it is resized', () => {
  const s = setup();
  const session = s.add('t1', { isPlainTerminal: true, firstResize: true });
  s.handlers.get('terminal-resize')({}, 't1', 90, 20);
  assert.equal(session._suppressBuffer, true);
  assert.equal(s.timers.length, 1, 'only the release: a terminal is not shaken');
  assert.equal(s.timers[0].ms, 200);
  s.timers[0].fn();
  assert.equal(session._suppressBuffer, false);
});

test('a resize of an exited, missing or foreign session does nothing', () => {
  const s = setup();
  s.add('gone', { exited: true });
  s.handlers.get('terminal-resize')({}, 'gone', 10, 10);
  s.handlers.get('terminal-resize')({}, 'nobody', 10, 10);
  assert.deepEqual(s.resizes, []);
  const held = setup({ allowed: false });
  held.add('a1');
  held.handlers.get('terminal-resize')({}, 'a1', 10, 10);
  assert.deepEqual(held.resizes, []);
});

test('closing a terminal detaches the window and forgets a session that has exited', () => {
  const s = setup();
  const live = s.add('live', { rendererAttached: true });
  const dead = s.add('dead', { rendererAttached: true, exited: true });
  s.handlers.get('close-terminal')({ sender: 'win' }, 'live');
  s.handlers.get('close-terminal')(null, 'dead');
  s.handlers.get('close-terminal')({}, 'nobody');
  assert.equal(live.rendererAttached, false);
  assert.equal(s.sessions.has('live'), true);
  assert.equal(dead.rendererAttached, false);
  assert.equal(s.sessions.has('dead'), false);

  const held = setup({ allowed: false });
  const other = held.add('a1', { rendererAttached: true });
  held.handlers.get('close-terminal')({}, 'a1');
  assert.equal(other.rendererAttached, true, 'a window that does not control it cannot detach it');
});
