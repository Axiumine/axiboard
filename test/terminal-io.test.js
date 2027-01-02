// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A live session's terminal as a phone and a squad use it: the session by its
// id, the PTY's size a phone fits and gives back, and the lines typed into a
// running session. main.js's code, moved to app/terminal-io.ts, run as written
// over fake sessions.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRemoteTerminals, createTypeIntoSession, drawForRemote } = require(srcPaths.file('src/main/app/terminal-io.ts'));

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

test('a session no window has sized gets its own size back from a phone, not 120x30', () => {
  const { calls, session, io } = load();
  const phone = { id: 'phone' };
  const kept = session('kept', { remoteFit: phone });
  Object.assign(kept.pty, { cols: 180, rows: 50 });
  io.resizeForRemote(kept, 45, 30);
  assert.deepEqual({ ...io.releaseRemoteFit(kept, phone) }, { cols: 180, rows: 50 });
  assert.deepEqual(calls.at(-2), ['resize', 'kept', 180, 50]);
});

/** A session picked up again, whose PTY keeps the size it is given. */
function pickedUp({ session, calls }, name, extra = {}) {
  const kept = session(name, { firstResize: true, ...extra });
  Object.assign(kept.pty, {
    cols: 180,
    rows: 50,
    resize(cols, rows) {
      calls.push(['resize', name, cols, rows]);
      if (extra.resizeFails) throw new Error('exited');
      Object.assign(kept.pty, { cols, rows });
    },
  });
  return kept;
}

test('a phone that opens a session no window has shown has its program draw the screen again, once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const all = load();
  const kept = pickedUp(all, 'kept');
  drawForRemote(kept);
  drawForRemote(kept);
  assert.deepEqual(all.calls, [], 'after the replay');
  t.mock.timers.tick(50);
  t.mock.timers.tick(50);
  assert.deepEqual(all.calls, [
    ['resize', 'kept', 181, 50],
    ['resize', 'kept', 180, 50],
  ]);
  assert.equal(kept.firstResize, true, 'the first window that shows it does it too');
  drawForRemote(kept);
  t.mock.timers.tick(200);
  assert.equal(all.calls.length, 2);
});

test('nothing is drawn again for a shell, a session a window has sized, one of no known size, or one that has ended', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const all = load();
  const unsized = pickedUp(all, 'unsized');
  Object.assign(unsized.pty, { cols: 0 });
  const ended = pickedUp(all, 'ended');
  const gone = pickedUp(all, 'gone', { resizeFails: true });
  for (const kept of [pickedUp(all, 'shell', { isPlainTerminal: true }), pickedUp(all, 'shown', { firstResize: false }), unsized, ended, gone]) drawForRemote(kept);
  ended.exited = true;
  t.mock.timers.tick(50);
  t.mock.timers.tick(50);
  assert.deepEqual(all.calls, [['resize', 'gone', 181, 50]]);
});

test('a CLI the user added draws its screen again, as the known ones', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const all = load();
  drawForRemote(pickedUp(all, 'mine', { isPlainTerminal: true, otherCli: { id: 'mine', name: 'Mine' } }));
  t.mock.timers.tick(50);
  assert.deepEqual(all.calls, [['resize', 'mine', 181, 50]]);
});

test('a size that comes meanwhile stays', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const all = load();
  const before = pickedUp(all, 'before');
  const during = pickedUp(all, 'during');
  drawForRemote(before);
  drawForRemote(during);
  before.pty.cols = 45;
  t.mock.timers.tick(50);
  during.pty.cols = 45;
  t.mock.timers.tick(50);
  assert.deepEqual(all.calls, [['resize', 'during', 181, 50]]);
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
