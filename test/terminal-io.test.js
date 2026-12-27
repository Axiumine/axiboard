// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A live session's terminal as a phone and a squad use it: the session by its
// id, the PTY's size a phone fits and gives back, and the lines typed into a
// running session. main.js's code, moved to app/terminal-io.ts, run as written
// over fake sessions.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRemoteTerminals, createTypeIntoSession } = require(srcPaths.file('src/main/app/terminal-io.ts'));

/** The app's sessions, and what reaches the phones and the terminals. */
function load() {
  const calls = [];
  const activeSessions = new Map();
  const context = {
    activeSessions,
    terminalFanout: { resized: (session, cols, rows) => calls.push(['fanout', session.name, cols, rows]) },
  };
  Object.assign(
    context,
    createRemoteTerminals(() => context),
    createTypeIntoSession(() => context),
  );
  const session = (name, extra = {}) => ({
    name,
    pty: {
      resize: (cols, rows) => {
        calls.push(['resize', name, cols, rows]);
        if (extra.resizeFails) throw new Error('exited');
      },
      write: (data) => calls.push(['write', name, data]),
    },
    ...extra,
  });
  return { calls, activeSessions, session, io: context };
}

test('a live session is found by its key, and one that has exited is not', () => {
  const { activeSessions, session, io } = load();
  const live = session('live');
  activeSessions.set('a', live);
  activeSessions.set('b', session('ended', { exited: true }));
  assert.equal(io.liveSession('a'), live);
  assert.equal(io.liveSession('b'), null);
  assert.equal(io.liveSession('c'), null);
});

test("a phone's resize sizes the PTY and tells the other phones, even when the PTY has gone", () => {
  const { calls, session, io } = load();
  io.resizeForRemote(session('s'), 80, 24);
  io.resizeForRemote(session('gone', { resizeFails: true }), 60, 20);
  assert.deepEqual(calls, [
    ['resize', 's', 80, 24],
    ['fanout', 's', 80, 24],
    ['resize', 'gone', 60, 20],
    ['fanout', 'gone', 60, 20],
  ]);
});

test("only the phone that fitted a PTY gives it the window's size back, or 120x30 when the window gave none", () => {
  const { calls, session, io } = load();
  const phone = { id: 'phone' };
  const sized = session('sized', { remoteFit: phone, desktopSize: { cols: 100, rows: 40 } });
  assert.equal(io.releaseRemoteFit(sized, { id: 'other' }), null);
  assert.deepEqual(calls, []);
  assert.deepEqual({ ...io.releaseRemoteFit(sized, phone) }, { cols: 100, rows: 40 });
  assert.equal(sized.remoteFit, null);
  assert.equal(io.releaseRemoteFit(sized, phone), null, 'once');
  const unsized = session('unsized', { remoteFit: phone });
  assert.deepEqual({ ...io.releaseRemoteFit(unsized, phone) }, { cols: 120, rows: 30 });
  assert.deepEqual(calls, [
    ['resize', 'sized', 100, 40],
    ['fanout', 'sized', 100, 40],
    ['resize', 'unsized', 120, 30],
    ['fanout', 'unsized', 120, 30],
  ]);
});

test('a line is typed into the first running session with that id, as its key or as its real id', () => {
  const { calls, activeSessions, session, io } = load();
  activeSessions.set('old', session('ended', { exited: true }));
  activeSessions.set('temp', session('rekeyed', { realSessionId: 'old' }));
  activeSessions.set('other', session('other'));
  activeSessions.set('again', session('again', { realSessionId: 'old' }));
  io.typeIntoSession('old', 'wake\r');
  io.typeIntoSession('other', 'x');
  io.typeIntoSession('temp', 'not by its key once it has a real id');
  io.typeIntoSession('none', 'y');
  assert.deepEqual(calls, [
    ['write', 'rekeyed', 'wake\r'],
    ['write', 'other', 'x'],
  ]);
});
