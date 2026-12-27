// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/session-windows.ts where test/session-windows.test.js does not go: a main window that is gone, windows that
// are gone and not yet taken off the list, ids that are not a session's, a page that fails to load with no message, and
// what is kept of the open windows for the next start.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSessionWindows, SESSION_WINDOW_SPEC } = require(srcPaths.file('session-windows'));

function contents(id) {
  const handlers = {};
  return {
    id,
    destroyed: false,
    sent: [],
    isDestroyed() {
      return this.destroyed;
    },
    send(channel, ...args) {
      this.sent.push([channel, ...args]);
    },
    once(event, fn) {
      handlers[event] = [...(handlers[event] ?? []), fn];
    },
    destroy() {
      this.destroyed = true;
      for (const fn of handlers.destroyed || []) fn();
    },
  };
}

function fakeWindow(webContents, load) {
  const handlers = {};
  return {
    webContents,
    closed: false,
    query: null,
    options: null,
    on(event, fn) {
      handlers[event] = [...(handlers[event] ?? []), fn];
    },
    isDestroyed() {
      return this.closed;
    },
    loadFile(_file, { query }) {
      this.query = query;
      return load();
    },
    close() {
      this.closed = true;
      webContents.destroy();
      for (const fn of handlers.closed || []) fn();
    },
  };
}

/** The windows over a main window that can be taken away, and pages that load or fail as the test says. */
function setup() {
  const main = contents(1);
  const state = { main: { webContents: main, isDestroyed: () => false, getBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) }, load: () => Promise.resolve(), quitting: false };
  const activeSessions = new Map();
  const created = [];
  const logged = [];
  const changes = { count: 0 };
  const told = [];
  const windows = createSessionWindows({
    createPageWindow: (_kind, _spec, options) => {
      const win = fakeWindow(contents(created.length + 2), () => state.load());
      win.options = options;
      created.push(win);
      return win;
    },
    getMainWindow: () => state.main,
    activeSessions,
    sessionNotices: { clientClosed() {}, setViewing() {} },
    emit: (...args) => {
      told.push(args);
    },
    quitting: () => state.quitting,
    bringForward() {},
    changed() {
      changes.count += 1;
    },
    log: { error: (message) => logged.push(message) },
  });
  const session = (id, extra = {}) => {
    const s = { outputBuffer: [], altScreen: false, isPlainTerminal: false, exited: false, ...extra };
    activeSessions.set(id, s);
    return s;
  };
  return { windows, state, main, activeSessions, created, logged, changes, told, session };
}

test('a window opened again has its sessions before its page loads: the main window, which takes the running ones at the start, leaves them', async () => {
  const { windows, main, session, created, told } = setup();
  const [s1, s2] = [session('s1'), session('s2')];
  const opening = windows.openAgain({ scope: 's1', sessionIds: ['s1', 's2', 'gone'] });
  const page = created[0].webContents;
  assert.deepEqual(windows.describe()[0].sessionIds, ['s1', 's2'], 'a quit now would keep them all');
  windows.reattach('s2', s2, main);
  assert.deepEqual([windows.ownerOf(s1), windows.ownerOf(s2)], [page, page]);
  assert.deepEqual(main.sent, [], 'nothing is replayed to the main window');
  await opening;
  assert.deepEqual(told, []);
  windows.reattach('s2', s2, page);
  windows.reattach('s2', s2, page);
  assert.deepEqual(told, [['session-owner-changed', 's2', 'window', false]], 'the main window is told once, when the page has it');
  assert.equal(windows.takeOwnership(s2, main), true, 'from then on it is as any other window');
  assert.equal(created[0].closed, false, 'it still has the first one');
});

test('a window closed by the user gives its sessions back to the main window; one closed by a quit keeps them for the next start', async () => {
  for (const quitting of [false, true]) {
    const { windows, state, session, created, told } = setup();
    const s1 = session('s1');
    await windows.open('s1');
    windows.takeOwnership(s1, created[0].webContents);
    told.length = 0;
    state.quitting = quitting;
    created[0].close();
    assert.equal(s1.owner, 'returning', 'its output goes to nobody meanwhile');
    assert.deepEqual(told, quitting ? [] : [['session-owner-changed', 's1', 'returning', false]]);
  }
});

test('the open windows are described with the sessions they show, and one opens again where it was, with those', async () => {
  const { windows, session, created, changes } = setup();
  const s1 = session('s1', { projectPath: '/p', runtime: 'claude' });
  const s2 = session('temp', { realSessionId: 's2' });
  session('s3', { exited: true, owner: 2 });
  await windows.open('s1');
  const [win] = created;
  assert.deepEqual(windows.describe(), [{ win, scope: 's1', sessionIds: ['s1'] }], 'one that has taken no session yet');
  windows.takeOwnership(s2, win.webContents);
  windows.takeOwnership(s1, win.webContents);
  assert.deepEqual(windows.describe(), [{ win, scope: 's1', sessionIds: ['s1', 's2'] }], 'its own first, then the others that run');
  assert.equal(changes.count, 3);
  assert.deepEqual(
    ['s1', 's2', 's3', 'gone'].map((id) => windows.runs(id)),
    [true, true, false, false],
  );
  windows.closeAll();
  assert.deepEqual([windows.describe(), changes.count], [[], 4]);

  await windows.openAgain({ scope: 'first', sessionIds: ['s1', 's2', 's4'], bounds: { x: 7, y: 8, width: 900, height: 600 } });
  assert.deepEqual(created[1].options, { bounds: { x: 7, y: 8, width: 900, height: 600 }, inactive: true });
  assert.deepEqual(created[1].query, { sessionWindow: 's1', windowScope: 'first', windowSessions: 's2\ns4', projectPath: '/p', kind: 'cli', runtime: 'claude' });
  assert.equal(windows.describe()[0].scope, 'first', 'the name of its panes stays through another restart');
  await windows.openAgain({ scope: 'other' });
  assert.equal(created.length, 2, 'with no session there is nothing to open');
  await windows.open('s9', { scope: 's9' });
  assert.equal(created[2].query.windowSessions, '');
});

test('a session window is 1000 by 700 and does not stay on top', () => {
  assert.deepEqual(SESSION_WINDOW_SPEC, { title: 'Session', width: 1000, height: 700, minWidth: 420, minHeight: 280, onTop: false });
});

test('with no main window, or a destroyed one, nothing opens, nothing is replayed and nothing is run for a session window', async () => {
  const app = setup();
  app.session('s1');
  await app.windows.open('s1');
  const win = app.created[0];
  app.state.main = null;
  assert.equal(app.windows.reattach('s1', app.session('s2'), null), null);
  assert.equal(app.windows.run(win.webContents, 'launchNewSession', []), false);
  await app.windows.open('s3');
  app.state.main = { webContents: app.main, isDestroyed: () => true, getBounds: () => ({}) };
  assert.equal(app.windows.reattach('s2', app.activeSessions.get('s2'), null), null);
  assert.equal(app.windows.run(win.webContents, 'launchNewSession', []), false);
  await app.windows.open('s4');
  assert.equal(app.created.length, 1, 'only the first window was made');
});

test("an id that is not a session's, or one a session has under its real id, is told apart when output is routed", async () => {
  const app = setup();
  const s1 = app.session('temp', { realSessionId: 'real' });
  await app.windows.open('real');
  const win = app.created[0];
  app.windows.reattach('temp', s1, win.webContents);
  for (const id of [undefined, '', 42, 'unknown']) assert.equal(app.windows.routesAway('terminal-data', [id]), false, String(id));
  assert.equal(app.windows.routesAway('terminal-data', ['real']), true, 'by its real id');
  assert.equal(app.windows.routesAway('terminal-data', ['temp']), true, 'by its first id');
});

test('a window that is gone and not yet taken off the list is skipped by the sink and left alone when a session leaves it', async () => {
  const app = setup();
  const s1 = app.session('s1');
  await app.windows.open('s1');
  const [win] = app.created;
  app.windows.reattach('s1', s1, win.webContents);
  assert.equal(s1.owner, win.webContents.id);
  win.closed = true; // destroyed, and its 'closed' not heard yet
  app.windows.windowSink('projects-changed', ['one']);
  assert.deepEqual(
    win.webContents.sent.filter(([channel]) => channel === 'projects-changed'),
    [],
  );
  assert.equal(app.windows.takeOwnership(s1, app.main), true);
  assert.equal(s1.owner, null);
  assert.equal(win.closed, true);
  // The owner it had was never a window of this list.
  const s2 = app.session('s2', { owner: 99 });
  assert.equal(app.windows.takeOwnership(s2, app.main), true);
  assert.equal(s2.owner, null);
});

test('a session that is not among the live ones changes owner without telling anyone', () => {
  const app = setup();
  const stray = { outputBuffer: [], altScreen: false, isPlainTerminal: false, owner: 99 };
  assert.equal(app.windows.takeOwnership(stray, app.main), true);
  assert.equal(stray.owner, null);
});

test('a page that fails to load with no message, or with a bare text, is logged by what it threw and its window goes', async () => {
  for (const [thrown, said] of [
    [undefined, 'undefined'],
    ['plain text', 'plain text'],
  ]) {
    const app = setup();
    app.state.load = () => Promise.reject(thrown);
    await app.windows.open('s1');
    assert.deepEqual(app.logged, [`[session-windows] could not load the window of s1: ${said}`]);
    assert.equal(app.created[0].closed, true);
  }
});
