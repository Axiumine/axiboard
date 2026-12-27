// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of windows of their own that open again, and the Improve prompt window (src/main/app/open-windows.ts,
// prompt-improver-window.ts) over fakes.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createOpenWindows } = require(srcPaths.file('src/main/app/open-windows.ts'));
const { createPromptImproverWindow } = require(srcPaths.file('src/main/app/prompt-improver-window.ts'));

function openWindows(over = {}) {
  const log = { info: [], warn: [] };
  const calls = { set: [], project: [], tool: [], session: [] };
  let settings = 'settings' in over ? over.settings : { openWindows: [{ kind: 'tool-a' }] };
  const api = createOpenWindows(() => ({
    getSetting: () => settings,
    setSetting: (key, value) => {
      calls.set.push([key, value]);
      if (over.setThrows) throw new Error('db locked');
    },
    describeOpenWindows: (_tools, _projects, sessions) =>
      over.describeThrows
        ? (() => {
            throw new Error('bad window');
          })()
        : ['described', ...sessions],
    windowsToRestore: (list, options) => {
      if (over.restoreThrows) throw new Error('bad list');
      calls.options = options;
      return over.entries || [];
    },
    toolWindows: new Map(),
    projectWindows: new Map(),
    TOOL_WINDOWS: { git: {}, tasks: {} },
    PROJECT_WINDOW_TABS: new Set(['plan']),
    dbModule: { getProject: (id) => (id === 'p1' ? { id } : null) },
    openProjectWindow: (...args) => {
      calls.project.push(args);
      if (over.openThrows) throw new Error('no window');
    },
    openToolWindow: (...args) => {
      calls.tool.push(args);
      if (over.openThrows) throw new Error('no window');
    },
    sessionWindows: {
      describe: () => over.sessions || [],
      runs: (id) => id === 's1',
      openAgain: (entry) => {
        calls.session.push(entry);
      },
    },
    log: { info: (...a) => log.info.push(a.join(' ')), warn: (...a) => log.warn.push(a.join(' ')) },
  }));
  return {
    api,
    log,
    calls,
    setSettings: (value) => {
      settings = value;
    },
  };
}

test('nothing is remembered until the saved windows have been opened again', () => {
  const o = openWindows();
  o.api.rememberOpenWindows();
  o.api.freezeOpenWindows();
  assert.deepEqual(o.calls.set, []);
});

test('opening again starts each saved window inactive, then the list follows every change', () => {
  const o = openWindows({
    entries: [
      { kind: 'project', projectId: 'p1', tab: 'plan', bounds: { x: 1 } },
      { kind: 'git', bounds: { x: 2 } },
    ],
  });
  o.api.restoreOpenWindows();
  assert.deepEqual(o.calls.project, [['p1', 'plan', { bounds: { x: 1 }, inactive: true }]]);
  assert.deepEqual(o.calls.tool, [['git', { bounds: { x: 2 }, inactive: true }]]);
  assert.deepEqual([...o.calls.options.toolKinds], ['git', 'tasks']);
  assert.equal(o.calls.options.projectExists('p1'), true);
  assert.equal(o.calls.options.projectExists('gone'), false);
  assert.match(o.log.info[0], /opened again 2 window/);
  assert.deepEqual(o.calls.set, [['global', { openWindows: ['described'] }]], 'the list is written once it is open again');
  o.api.restoreOpenWindows();
  assert.equal(o.calls.project.length, 1, 'a second call finds the list unfrozen and does nothing');
  o.api.freezeOpenWindows();
  assert.equal(o.calls.set.length, 2, 'freezing takes the list as it is');
  o.api.rememberOpenWindows();
  assert.equal(o.calls.set.length, 2, 'and keeps it so');
});

test('a session window opens again as it was kept, and the open ones are in the list', () => {
  const entry = { kind: 'session', scope: 's0', sessionIds: ['s1'], bounds: { x: 3 } };
  const o = openWindows({ entries: [entry], sessions: ['a session window'] });
  o.api.restoreOpenWindows();
  assert.deepEqual(o.calls.session, [entry]);
  assert.deepEqual([o.calls.options.sessionRuns('s1'), o.calls.options.sessionRuns('ended')], [true, false]);
  assert.deepEqual(o.calls.set, [['global', { openWindows: ['described', 'a session window'] }]]);
});

test('a saved setting that is missing is an empty list, and nothing is logged for no window', () => {
  const o = openWindows({ settings: null });
  o.api.restoreOpenWindows();
  assert.deepEqual(o.calls.project.concat(o.calls.tool), []);
  assert.deepEqual(o.log.info, []);
  assert.deepEqual(o.calls.set, [['global', { openWindows: ['described'] }]]);
});

test('a window that fails to open, a list that cannot be read and a list that cannot be written are logged and let be', () => {
  const failing = openWindows({ entries: [{ kind: 'git' }], openThrows: true });
  failing.api.restoreOpenWindows();
  assert.match(failing.log.warn[0], /could not open git again: no window/);

  const unreadable = openWindows({ restoreThrows: true });
  unreadable.api.restoreOpenWindows();
  assert.match(unreadable.log.warn[0], /could not read the windows to open again: bad list/);

  const unwritable = openWindows({ setThrows: true });
  unwritable.api.restoreOpenWindows();
  assert.match(unwritable.log.warn[0], /could not remember the open windows: db locked/);

  const undescribable = openWindows({ describeThrows: true });
  undescribable.api.restoreOpenWindows();
  assert.match(undescribable.log.warn[0], /could not remember the open windows: bad window/);
});

function improver(over = {}) {
  const handlers = new Map();
  const events = new Map();
  const forward = [];
  const pages = [];
  const applied = [];
  let made;
  const win = (destroyed = false) => ({ isDestroyed: () => destroyed, loadFile: (file, options) => pages.push([file, options.query]) });
  const owner = over.owner === undefined ? win() : over.owner;
  const main = over.main === undefined ? win() : over.main;
  const result = createPromptImproverWindow(
    { handle: (channel, fn) => handlers.set(channel, fn), on: (channel, fn) => events.set(channel, fn) },
    {
      createPromptImproverWindows: (deps) => {
        made = deps;
        return {
          open: (state) => ['open', state],
          take: (token) => ['take', token],
          apply: async () => over.applyResult ?? { ok: true },
          applied: (id, res) => applied.push([id, res]),
        };
      },
      bringForward: (w) => forward.push(w),
    },
    () => ({
      createPageWindow: (kind, spec) => {
        pages.push([kind, spec.title]);
        return win();
      },
      appPaths: { page: (name) => `/out/${name}` },
      sessionWindows: { ownerWindow: (id) => (id === 'owned' ? owner : null) },
      mainWindow: main,
    }),
  );
  return { ...result, handlers, events, forward, pages, applied, deps: () => made, owner, main };
}

test('the window is made from the page window, titled by the session when it has a name', () => {
  const i = improver();
  const { openWindow } = i.deps();
  openWindow({ token: 't1', title: 'Fix it' });
  openWindow({ token: 't2' });
  assert.deepEqual(i.pages, [
    ['prompt-improver', 'Improve prompt · Fix it'],
    ['/out/prompt-improver.html', { token: 't1' }],
    ['prompt-improver', 'Improve prompt'],
    ['/out/prompt-improver.html', { token: 't2' }],
  ]);
});

test('Insert and Replace go to the window that owns the session, else the main window', () => {
  const i = improver();
  assert.equal(i.deps().mainWindow('owned'), i.owner);
  assert.equal(i.deps().mainWindow('other'), i.main);
});

test('the handlers open, take, apply and answer through the windows object', async () => {
  const i = improver();
  assert.deepEqual(i.handlers.get('open-prompt-improver-window')(null, { a: 1 }), ['open', { a: 1 }]);
  assert.deepEqual(i.handlers.get('get-prompt-improver-window-state')(null, 'tok'), ['take', 'tok']);
  i.events.get('prompt-improver-applied')(null, 'r1', { ok: true });
  assert.deepEqual(i.applied, [['r1', { ok: true }]]);
  assert.deepEqual(await i.handlers.get('apply-prompt-improvement')(null, { sessionId: 'owned' }), { ok: true });
  assert.deepEqual(i.forward, [i.owner], 'the window of the session comes forward');
  await i.handlers.get('apply-prompt-improvement')(null, { sessionId: 'other' });
  assert.deepEqual(i.forward, [i.owner, i.main], 'else the main one');
});

test('a change that failed, or a window that is gone, brings nothing forward', async () => {
  const failed = improver({ applyResult: { ok: false } });
  await failed.handlers.get('apply-prompt-improvement')(null, { sessionId: 'owned' });
  assert.deepEqual(failed.forward, []);
  const gone = improver({ owner: { isDestroyed: () => true } });
  await gone.handlers.get('apply-prompt-improvement')(null, { sessionId: 'owned' });
  assert.deepEqual(gone.forward, []);
  const none = improver({ main: null });
  await none.handlers.get('apply-prompt-improvement')(null, null);
  assert.deepEqual(none.forward, []);
});
