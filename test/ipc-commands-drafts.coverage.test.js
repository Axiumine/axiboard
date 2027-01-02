// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/commands.ts and ipc/drafts.ts: what each handler asks its dependencies and what it answers.
const srcPaths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const commands = require(srcPaths.file('ipc/commands'));
const drafts = require(srcPaths.file('ipc/drafts'));

function commandsWorld({ catalog = { cli: 'claude' }, refresh = () => Promise.resolve() } = {}) {
  const calls = [];
  const ipc = fakeIpc();
  commands.register(ipc.ipcMain, () => ({
    commandCatalog: {
      clis: () => ['claude', 'codex', 'opencode'],
      forSession: (context, options) => {
        calls.push(['forSession', context, options]);
        return catalog;
      },
    },
    harnessEnabled: (id) => id !== 'codex',
    commandCatalogContext: (sessionId, hint) => ({ sessionId, hint }),
    commandDocs: {
      maybeRefresh: (cli) => {
        calls.push(['refresh', cli]);
        return refresh(cli);
      },
    },
  }));
  return { ipc, calls };
}

test('the catalog lists only the CLIs whose harness is enabled', () => {
  const { ipc } = commandsWorld();
  assert.deepEqual(ipc.invoke('get-command-catalog-clis'), ['claude', 'opencode']);
});

test('a session id that is not a non-empty string gets no catalog', () => {
  const { ipc, calls } = commandsWorld();
  assert.equal(ipc.invoke('get-command-catalog', 42, {}), null);
  assert.equal(ipc.invoke('get-command-catalog', '', {}), null);
  assert.deepEqual(calls, []);
});

test('a session catalog is read with the CLI and the runtime hint the page named, and its docs refresh', () => {
  const { ipc, calls } = commandsWorld();
  assert.deepEqual(ipc.invoke('get-command-catalog', 's1', { cli: 'codex', runtime: 'herdr' }), { cli: 'claude' });
  assert.deepEqual(calls, [
    ['forSession', { sessionId: 's1', hint: 'herdr' }, { cli: 'codex' }],
    ['refresh', 'claude'],
  ]);
});

test('without options, or with options of the wrong type, the CLI and the hint stay unset', () => {
  const { ipc, calls } = commandsWorld();
  ipc.invoke('get-command-catalog', 's1', null);
  ipc.invoke('get-command-catalog', 's2', { cli: 3, runtime: 4 });
  assert.deepEqual(
    calls.filter((c) => c[0] === 'forSession'),
    [
      ['forSession', { sessionId: 's1', hint: null }, { cli: undefined }],
      ['forSession', { sessionId: 's2', hint: null }, { cli: undefined }],
    ],
  );
});

test('no catalog for the session: nothing refreshes, and a docs refresh that fails is swallowed', async () => {
  const none = commandsWorld({ catalog: null });
  assert.equal(none.ipc.invoke('get-command-catalog', 's1', {}), null);
  assert.deepEqual(
    none.calls.filter((c) => c[0] === 'refresh'),
    [],
  );
  const failing = commandsWorld({ refresh: () => Promise.reject(new Error('offline')) });
  assert.deepEqual(failing.ipc.invoke('get-command-catalog', 's1', {}), { cli: 'claude' });
  await new Promise((resolve) => setImmediate(resolve));
});

function draftsWorld({ windows = [], setResult = { ok: true } } = {}) {
  const ipc = fakeIpc();
  const calls = [];
  const warnings = [];
  const changes = [];
  drafts.register(ipc.ipcMain, () => ({
    drafts: {
      get: (file) => {
        calls.push(['get', file]);
        return `draft of ${file}`;
      },
      set: (file, draft) => {
        calls.push(['set', file, draft]);
        return setResult;
      },
      remove: (file) => {
        calls.push(['remove', file]);
      },
      list: () => ['a', 'b'],
    },
    BrowserWindow: { getAllWindows: () => windows },
    log: { warn: (message) => warnings.push(message) },
    changed: (file, state) => changes.push([file, state]),
  }));
  return { ipc, calls, warnings, changes };
}

function window(sender, { destroyed = false } = {}) {
  const sent = [];
  return { isDestroyed: () => destroyed, webContents: { ...sender, send: (channel, change) => sent.push([channel, change]) }, sent };
}

test('draft-get answers the draft synchronously through returnValue', () => {
  const { ipc } = draftsWorld();
  const event = {};
  ipc.listeners.get('draft-get')(event, '/a.txt');
  assert.equal(event.returnValue, 'draft of /a.txt');
});

test('a draft that is kept is told to the other open windows only', () => {
  const sender = { id: 1 };
  const mine = window(sender);
  mine.webContents = Object.assign(sender, { send: (...a) => mine.sent.push(a) });
  const other = window({ id: 2 });
  const gone = window({ id: 3 }, { destroyed: true });
  const { ipc, warnings, changes } = draftsWorld({ windows: [mine, other, gone] });
  const event = { sender };
  ipc.listeners.get('draft-set')(event, '/a.txt', { content: 'new', base: 'old' });
  assert.deepEqual(event.returnValue, { ok: true });
  assert.deepEqual(other.sent, [['draft-changed', { filePath: '/a.txt', state: 'dirty', content: 'new', base: 'old' }]]);
  assert.deepEqual(mine.sent, []);
  assert.deepEqual(gone.sent, []);
  assert.deepEqual(warnings, []);
  // And to who is not a window: the paired devices.
  assert.deepEqual(changes, [['/a.txt', 'dirty']]);
});

test('a draft that cannot be kept is logged and answered as it failed, and nobody is told', () => {
  const other = window({ id: 2 });
  const { ipc, warnings } = draftsWorld({ windows: [other], setResult: { ok: false, error: 'disk full' } });
  const event = { sender: { id: 1 } };
  ipc.listeners.get('draft-set')(event, '/a.txt', { content: 'x' });
  assert.deepEqual(event.returnValue, { ok: false, error: 'disk full' });
  assert.deepEqual(warnings, ['[drafts] could not keep unsaved changes: disk full']);
  assert.deepEqual(other.sent, []);
});

test('removing a draft tells the other windows the text the file has now, whatever the change is', () => {
  const other = window({ id: 2 });
  const { ipc, calls } = draftsWorld({ windows: [other] });
  const first = { sender: { id: 1 } };
  ipc.listeners.get('draft-remove')(first, '/a.txt', { content: 'saved' });
  assert.equal(first.returnValue, true);
  const second = { sender: { id: 1 } };
  ipc.listeners.get('draft-remove')(second, '/b.txt', null);
  assert.deepEqual(calls, [
    ['remove', '/a.txt'],
    ['remove', '/b.txt'],
  ]);
  assert.deepEqual(other.sent, [
    ['draft-changed', { filePath: '/a.txt', state: 'clean', content: 'saved' }],
    ['draft-changed', { filePath: '/b.txt', state: 'clean', content: undefined }],
  ]);
});

test('what a draft was written or let go on goes to the other windows with the change', () => {
  const other = window({ id: 2 });
  const { ipc } = draftsWorld({ windows: [other] });
  ipc.listeners.get('draft-set')({ sender: { id: 1 } }, '/a.txt', { content: 'new', base: 'old', over: 'theirs' });
  ipc.listeners.get('draft-remove')({ sender: { id: 1 } }, '/a.txt', { content: 'saved', over: 'new' });
  assert.deepEqual(other.sent, [
    ['draft-changed', { filePath: '/a.txt', state: 'dirty', content: 'new', base: 'old', over: 'theirs' }],
    ['draft-changed', { filePath: '/a.txt', state: 'clean', content: 'saved', over: 'new' }],
  ]);
});

test('list-drafts answers what the store lists', () => {
  const { ipc } = draftsWorld();
  assert.deepEqual(ipc.invoke('list-drafts'), ['a', 'b']);
});
