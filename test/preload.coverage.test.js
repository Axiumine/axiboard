// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/preload/index.ts loaded as a module (test/ipc-contract.test.js runs a bundle of it in a vm, which no coverage reader
// follows): over a stand-in for electron, every member of window.api that the table builds makes its one call or adds its
// one listener, and the members written by hand do what their names say.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { API_TABLE } = require(srcPaths.file('src/common/ipc/api-table'));

const calls = [];
const listeners = [];
const exposed = {};
const ipcRenderer = {
  invoke: (channel, ...args) => {
    calls.push(['invoke', channel, ...args]);
    return `invoked:${channel}`;
  },
  send: (channel, ...args) => {
    calls.push(['send', channel, ...args]);
  },
  sendSync: (channel, ...args) => {
    calls.push(['sendSync', channel, ...args]);
    return `sync:${channel}`;
  },
  on: (channel, handler) => {
    listeners.push({ channel, handler });
  },
  removeListener: (channel, handler) => {
    const at = listeners.findIndex((entry) => entry.channel === channel && entry.handler === handler);
    if (at >= 0) listeners.splice(at, 1);
  },
};
const electron = {
  contextBridge: {
    exposeInMainWorld: (key, api) => {
      exposed[key] = api;
    },
  },
  ipcRenderer,
  webUtils: { getPathForFile: (file) => `path-of:${file.name}` },
};

// The module asks for 'electron': the package gives the path of the program, so the stand-in goes where it would be found.
const electronPath = require.resolve('electron');
require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, children: [], paths: [], exports: electron };
require(srcPaths.file('src/preload/index'));
const api = exposed.api;

const emit = (channel, ...args) => {
  for (const entry of [...listeners]) if (entry.channel === channel) entry.handler({}, ...args);
};

test('the api is exposed to the page as window.api, with every member of the table and the ones written by hand', () => {
  assert.ok(api);
  for (const name of Object.keys(API_TABLE)) assert.equal(typeof api[name], 'function', name);
  for (const name of ['getProjectDiskUsage', 'revealMainFromSidebar', 'setSidebarWindowOnTop', 'onSidebarWindowCloseRequested', 'onKnowledgeChanged', 'onHarnessesChanged', 'onProjectsChanged', 'getPathForFile']) {
    assert.equal(typeof api[name], 'function', name);
  }
  assert.equal(api.platform, process.platform);
});

test('each member of the table makes the call of its row, with as many arguments as the row names and undefined for the ones left out', () => {
  for (const [name, { kind, channel, args }] of Object.entries(API_TABLE)) {
    if (kind === 'on') continue;
    calls.length = 0;
    const given = args.map((_, i) => `a${i}`);
    const result = api[name](...given, 'too many');
    assert.deepEqual(calls, [[kind, channel, ...given]], name);
    const answers = { sendSync: `sync:${channel}`, invoke: `invoked:${channel}`, send: undefined };
    assert.equal(result, answers[kind], name);
    if (args.length) {
      calls.length = 0;
      api[name]();
      assert.deepEqual(calls, [[kind, channel, ...args.map(() => undefined)]], `${name} without arguments`);
    }
  }
});

test('each listener of the table gets the arguments the row names, and the function it returns removes that listener only', () => {
  for (const [name, { kind, channel, args }] of Object.entries(API_TABLE)) {
    if (kind !== 'on') continue;
    const received = [];
    const first = api[name]((...values) => received.push(values));
    const second = api[name](() => {});
    assert.equal(listeners.filter((entry) => entry.channel === channel).length, 2, name);
    const sent = [0, 1, 2, 3, 4, 5].map((n) => `v${n}`);
    emit(channel, ...sent);
    assert.deepEqual(received, [sent.slice(0, args.length)], name);
    first();
    emit(channel, ...sent);
    assert.equal(received.length, 1, `${name}: removed`);
    second();
    assert.equal(listeners.filter((entry) => entry.channel === channel).length, 0, name);
  }
});

test('a listener of the table given no function throws when its event comes, as a call of it would', () => {
  const [name, entry] = Object.entries(API_TABLE).find(([, row]) => row.kind === 'on');
  const remove = api[name]('not a function');
  assert.throws(() => emit(entry.channel), { name: 'TypeError', message: 'callback is not a function' });
  remove();
});

test('the members written by hand: a flag is a flag, a payload has its default, the file path comes from electron', () => {
  calls.length = 0;
  api.getProjectDiskUsage();
  api.getProjectDiskUsage(true);
  api.getProjectDiskUsage('yes');
  api.revealMainFromSidebar();
  api.revealMainFromSidebar('focus');
  api.setSidebarWindowOnTop(0);
  api.setSidebarWindowOnTop(1);
  assert.deepEqual(calls, [
    ['invoke', 'get-project-disk-usage', false],
    ['invoke', 'get-project-disk-usage', true],
    ['invoke', 'get-project-disk-usage', false],
    ['invoke', 'sidebar-window-reveal-main', false],
    ['invoke', 'sidebar-window-reveal-main', true],
    ['invoke', 'sidebar-window-set-on-top', false],
    ['invoke', 'sidebar-window-set-on-top', true],
  ]);
  const seen = [];
  const stops = [api.onSidebarWindowCloseRequested((...a) => seen.push(['close', a])), api.onHarnessesChanged((...a) => seen.push(['harnesses', a])), api.onKnowledgeChanged((payload) => seen.push(['knowledge', payload])), api.onProjectsChanged((reason) => seen.push(['projects', reason]))];
  emit('sidebar-window-close-requested', 'ignored');
  emit('harnesses-changed', 'ignored');
  emit('knowledge-changed', null);
  emit('knowledge-changed', { id: 1 });
  emit('projects-changed', undefined);
  emit('projects-changed', 'sessions');
  assert.deepEqual(seen, [
    ['close', []],
    ['harnesses', []],
    ['knowledge', {}],
    ['knowledge', { id: 1 }],
    ['projects', 'project'],
    ['projects', 'sessions'],
  ]);
  for (const stop of stops) stop();
  assert.equal(listeners.length, 0);
  assert.equal(api.getPathForFile({ name: 'a.txt' }), 'path-of:a.txt');
});

test('the licence documents are listed, read and opened by id, and the page hears when the window asks to show them', () => {
  calls.length = 0;
  assert.equal(api.licenseDocuments.list(), 'invoked:license-documents-list');
  assert.equal(api.licenseDocuments.read('mit'), 'invoked:license-documents-read');
  assert.equal(api.licenseDocuments.open('mit'), 'invoked:license-documents-open');
  assert.deepEqual(calls, [
    ['invoke', 'license-documents-list'],
    ['invoke', 'license-documents-read', 'mit'],
    ['invoke', 'license-documents-open', 'mit'],
  ]);
  let shown = 0;
  const stop = api.licenseDocuments.onShow(() => {
    shown += 1;
  });
  emit('show-licenses', 'ignored');
  assert.equal(shown, 1);
  stop();
  emit('show-licenses');
  assert.equal(shown, 1);
});
