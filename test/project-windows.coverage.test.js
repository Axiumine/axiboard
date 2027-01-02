// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/project-windows.ts: a project's tab in a window of its own, over a fake page window.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

// The log the windows' loads report to, in place of electron-log's file: loaded fresh with it.
const logFile = require.resolve('electron-log');
const warnings = [];
require.cache[logFile] = { id: logFile, filename: logFile, loaded: true, children: [], paths: [], exports: { warn: (...args) => warnings.push(args) } };
const W = require(srcPaths.file('src/main/app/project-windows.ts'));
afterEach(() => {
  warnings.length = 0;
});

function setup({ loadFails = null } = {}) {
  const sinks = [];
  const created = [];
  const calls = { forward: [], remembered: 0 };
  const createPageWindow = (kind, spec, options) => {
    const win = new EventEmitter();
    Object.assign(win, {
      kind,
      spec,
      options,
      sent: [],
      destroyed: false,
      loaded: null,
      isDestroyed() {
        return win.destroyed;
      },
      loadFile(file, opts) {
        win.loaded = [file, opts.query];
        return loadFails ? Promise.reject(loadFails) : Promise.resolve();
      },
      webContents: { send: (...args) => win.sent.push(args) },
    });
    created.push(win);
    return win;
  };
  const { projectWindows, openProjectWindow } = W.createProjectWindows(
    (sink) => sinks.push(sink),
    () => ({
      bringForward: (win) => calls.forward.push(win),
      createPageWindow,
      appPaths: { page: (name) => `/out/${name}` },
      rememberOpenWindows: () => {
        calls.remembered += 1;
      },
    }),
  );
  return { projectWindows, openProjectWindow, sink: sinks[0], created, calls };
}

test('the tabs, specs and events a project window lives on', () => {
  assert.equal(W.PROJECT_WINDOW_TABS.has('plan'), true);
  assert.equal(W.PROJECT_WINDOW_TABS.has('factory'), true);
  assert.equal(W.PROJECT_WINDOW_TABS.has('queue'), true);
  assert.equal(W.PROJECT_WINDOW_TABS.has('terminals'), false);
  assert.equal(W.PROJECT_WINDOW_SPEC.webview, true);
  assert.equal(W.NOTE_WINDOW_SPEC.width, 560);
  assert.equal(W.PROJECT_WINDOW_TABS.has('sessions'), true);
  for (const channel of ['cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'process-exited']) assert.equal(W.PROJECT_WINDOW_EVENTS.has(channel), true, channel);
  assert.equal(W.PROJECT_WINDOW_RUN.has('openSession'), true);
  assert.equal(W.PROJECT_WINDOW_EVENTS.has('projects-changed'), true);
  assert.equal(W.PROJECT_WINDOW_EVENTS.has('factory-changed'), true);
  for (const channel of ['merge-queue-changed', 'merge-queue-dashboard-data', 'merge-queue-dashboard-exit']) assert.equal(W.PROJECT_WINDOW_EVENTS.has(channel), true, channel);
  assert.equal(W.PROJECT_WINDOW_EVENTS.has('activity-changed'), true);
  assert.equal(W.PROJECT_WINDOW_EVENTS.has('session-changes-changed'), true);
  assert.equal(W.PROJECT_WINDOW_EVENTS.has('confirmations-changed'), true);
  assert.deepEqual(
    ['openConversation', 'openStartedSession', 'goToMapTarget'].map((name) => W.PROJECT_WINDOW_RUN.has(name)),
    [true, true, true],
  );
});

test('a window opens for a project and a tab, a little lower for each of the same tab, and the note is a smaller one', () => {
  const s = setup();
  assert.equal(s.openProjectWindow('p1', 'plan'), true);
  assert.equal(s.openProjectWindow('p2', 'plan', { bounds: { x: 1 }, inactive: true }), true);
  assert.equal(s.openProjectWindow('p1', 'note'), true);
  assert.deepEqual(
    s.created.map((w) => [w.kind, w.options.offset, w.spec === W.NOTE_WINDOW_SPEC]),
    [
      ['project-plan', 0, false],
      ['project-plan', 24, false],
      ['project-note', 0, true],
    ],
  );
  assert.deepEqual(s.created[1].options, { offset: 24, bounds: { x: 1 }, inactive: true });
  assert.deepEqual(s.created[0].loaded, ['/out/index.html', { projectWindow: 'p1', tab: 'plan' }]);
  assert.equal(s.calls.remembered, 3);
});

test('a project and tab that already have a window bring it forward; a destroyed one is replaced', () => {
  const s = setup();
  s.openProjectWindow('p1', 'plan');
  assert.equal(s.openProjectWindow('p1', 'plan'), true);
  assert.deepEqual(s.calls.forward, [s.created[0]]);
  assert.equal(s.created.length, 1);
  s.created[0].destroyed = true;
  assert.equal(s.openProjectWindow('p1', 'plan'), true);
  assert.equal(s.created.length, 2);
});

test('the session map has a window of its own, of every project: no project has that tab, and the map no other', () => {
  const s = setup();
  assert.equal(s.openProjectWindow('*', 'map'), true);
  assert.deepEqual([s.created[0].spec.title, s.created[0].spec.webview, [...s.projectWindows.keys()]], ['Session map', true, ['*\nmap']]);
  assert.equal(s.openProjectWindow('p1', 'map'), false);
  assert.equal(s.created.length, 1);
});

test('a project id or tab that is not valid opens nothing', () => {
  const s = setup();
  for (const [id, tab] of [
    [null, 'plan'],
    ['', 'plan'],
    [7, 'plan'],
    ['x'.repeat(201), 'plan'],
    ['p1', 'nope'],
  ]) {
    assert.equal(s.openProjectWindow(id, tab), false, String(id));
  }
  assert.equal(s.created.length, 0);
});

test('closing a window forgets it under the tab it shows now, and the open windows are remembered', () => {
  const s = setup();
  s.openProjectWindow('p1', 'plan');
  s.openProjectWindow('p2', 'plan');
  s.projectWindows.set('p1\ntodos', s.created[0]);
  s.projectWindows.delete('p1\nplan');
  s.created[0].emit('closed');
  assert.deepEqual([...s.projectWindows.keys()], ['p2\nplan']);
  assert.equal(s.calls.remembered, 3);
});

test('the events of a project page reach the project windows that are still there', () => {
  const s = setup();
  s.openProjectWindow('p1', 'plan');
  s.openProjectWindow('p1', 'git');
  s.created[1].destroyed = true;
  s.sink('projects-changed', ['all']);
  s.sink('terminal-data', ['x']);
  assert.deepEqual(s.created[0].sent, [['projects-changed', 'all']]);
  assert.deepEqual(s.created[1].sent, []);
});

test('a session row of a project window gets its context as it changes, goes and moves to a new id', () => {
  const s = setup();
  s.openProjectWindow('p1', 'overview');
  const events = [
    ['session-context', 's1', { tokens: 9, window: null }],
    ['session-forked', 's1', 's2'],
    ['session-detected', 't', 's3'],
    ['session-context', 's2', null],
  ];
  for (const [channel, ...args] of events) s.sink(channel, args);
  assert.deepEqual(s.created[0].sent, events);
});

test('a page that does not load is logged with the name of the window, not left as an unhandled rejection', async () => {
  const failure = new Error('ERR_FILE_NOT_FOUND');
  const s = setup({ loadFails: failure });
  s.openProjectWindow('p1', 'git');
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(warnings, [['[window] the git window of a project did not load', failure]]);
});

test('the session map has a window of its own: of every project, on a tab that no project has', () => {
  const { EVERY_PROJECT, MAP_TAB, isMapWindow } = require(srcPaths.file('src/common/session-map-window'));
  const s = setup();
  assert.equal(W.PROJECT_WINDOW_TABS.has(MAP_TAB), false);
  assert.equal(s.openProjectWindow(EVERY_PROJECT, MAP_TAB), true);
  assert.equal(s.created[0].spec, W.MAP_WINDOW_SPEC);
  assert.deepEqual([isMapWindow(EVERY_PROJECT, MAP_TAB), isMapWindow('p1', MAP_TAB), isMapWindow(EVERY_PROJECT, 'plan')], [true, false, false]);
});
