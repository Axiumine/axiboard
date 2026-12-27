// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an Overview in a window of its own asks of another tab's window (src/main/ipc/tab-requests.ts, ask-tab-window in
// src/main/ipc/windows.ts): that window comes forward and does it, once its page shows the project.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { fakeIpc } = require('../testing/fake-ipc');
const paths = require('../testing/paths');

const { TabRequests } = require(paths.file('src/main/ipc/tab-requests'));
const { register } = require(paths.file('src/main/ipc/windows'));

const pageOf = () => {
  const page = Object.assign(new EventEmitter(), { sent: [], send: (...args) => page.sent.push(args) });
  return page;
};
const loadsAgain = (page) => page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });

test('a page that is not ready gets what it was asked when it is, in order, and one that is loaded again waits once more', () => {
  const requests = new TabRequests();
  const page = pageOf();
  requests.ask(page, ['p1', 'first']);
  requests.ask(page, ['p1', 'second']);
  assert.deepEqual(page.sent, []);
  requests.ready(page);
  assert.deepEqual(page.sent, [
    ['tab-window-action', 'p1', 'first'],
    ['tab-window-action', 'p1', 'second'],
  ]);
  requests.ask(page, ['p1', 'third']);
  requests.ready(page);
  assert.equal(page.sent.length, 3, 'nothing is done twice');
  for (const elsewhere of [
    { isMainFrame: false, isSameDocument: false },
    { isMainFrame: true, isSameDocument: true },
  ])
    page.emit('did-start-navigation', elsewhere);
  requests.ask(page, ['p1', 'fourth']);
  assert.equal(page.sent.length, 4);
  loadsAgain(page);
  requests.ask(page, ['p1', 'fifth']);
  assert.deepEqual([page.sent.length, page.listenerCount('did-start-navigation')], [4, 0]);
  requests.ready(page);
  assert.deepEqual([page.sent.at(-1), page.listenerCount('did-start-navigation')], [['tab-window-action', 'p1', 'fifth'], 1]);
});

test('only a window of the same project is asked, and it comes forward', () => {
  const ipc = fakeIpc();
  const forward = [];
  const windowOf = (over = {}) => ({ webContents: pageOf(), isDestroyed: () => false, ...over });
  const [overview, git, other] = [windowOf(), windowOf(), windowOf()];
  const projectWindows = new Map([
    ['p1\noverview', overview],
    ['p1\ngit', git],
    ['p1\nplan', windowOf({ isDestroyed: () => true })],
    ['p2\nfiles', other],
  ]);
  register(ipc.ipcMain, { projectWindows, bringForward: (win) => forward.push(win), windowPin: {}, sessionWindows: {} });
  const ask = (sender, ...args) => ipc.handlers.get('ask-tab-window')({ sender }, ...args);
  const asks = [
    [other.webContents, 'git'],
    [pageOf(), 'git'],
    [overview.webContents, 'files'],
    [overview.webContents, 'plan'],
    [overview.webContents, 'overview'],
    [overview.webContents, null],
  ];
  for (const [sender, tab] of asks) assert.equal(ask(sender, tab, 'x'), false, String(tab));
  assert.deepEqual(forward, []);
  assert.equal(ask(overview.webContents, 'git', { op: 'commit' }), true);
  assert.deepEqual([forward, git.webContents.sent], [[git], []]);
  ipc.listeners.get('tab-window-ready')({ sender: git.webContents });
  assert.deepEqual(git.webContents.sent, [['tab-window-action', { op: 'commit' }]]);
});
