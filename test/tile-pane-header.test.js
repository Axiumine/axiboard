// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A split pane's header is its session's own (views/tiles/tile-view.ts): what it
// says of the session (tilePaneStatus) and which buttons it has
// (tilePaneButtons), as #terminal-header says and shows them for a session
// shown alone.
const srcPaths = require('../testing/paths');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function page(globals = {}) {
  const context = vm.createContext({ console, Map, Set, JSON, Object, Array, ...globals });
  vm.runInContext(legacyScript('tile-layout-model.js'), context);
  vm.runInContext(legacyScript('tile-view.js'), context);
  return context;
}

test('the state in words: Running, Running · IDE off, Stopped', () => {
  const context = page({
    activePtyIds: new Set(['A', 'B']),
    sessionBusyState: new Map([['A', true], ['C', true]]),
    ideLostSessions: new Set(['B', 'C']),
    filePanelState: new Map([['A', { mcpActive: true }], ['C', { mcpActive: false }]]),
  });
  const status = id => plain(vm.runInContext(`tilePaneStatus(${JSON.stringify(id)})`, context));
  assert.deepEqual(status('A'), { running: true, busy: true, ideLost: false, ide: true, label: 'Running' });
  assert.deepEqual(status('B'), { running: true, busy: false, ideLost: true, ide: false, label: 'Running · IDE off' });
  // Not running: neither busy nor "IDE off", whatever was left behind.
  assert.deepEqual(status('C'), { running: false, busy: false, ideLost: false, ide: false, label: 'Stopped' });
});

test('without the other scripts a pane reads as stopped', () => {
  // tile-view.ts imports activePtyIds and filePanelState (R23) where the script checked typeof: an empty one is the absent one.
  const context = page({ activePtyIds: new Set(), filePanelState: new Map() });
  assert.deepEqual(plain(vm.runInContext('tilePaneStatus("A")', context)),
    { running: false, busy: false, ideLost: false, ide: false, label: 'Stopped' });
});

test('the buttons follow the session', () => {
  const sessions = {
    claude: { sessionId: 'A', runtime: 'claude' },
    shell: { sessionId: 'B', type: 'terminal' },
    archived: { sessionId: 'C', runtime: 'claude', archived: 1 },
  };
  const context = page({
    openSessions: new Map([['A', { shadow: null }], ['B', { shadow: {} }]]),
    sessionHasCommandCatalog: session => session.type !== 'terminal',
    sessionCanImprove: session => session.type !== 'terminal',
    popOutSession() {},
    showSessionWindow() {},
  });
  const buttons = (session, running) => plain(context.tilePaneButtons(session.sessionId, session, { running }));
  assert.deepEqual(buttons(sessions.claude, true),
    { commands: true, improve: true, window: true, windowOpen: false, split: true, stop: true });
  // A shell has no catalog here; its window is open already: Show window.
  assert.deepEqual(buttons(sessions.shell, false),
    { commands: false, improve: false, window: true, windowOpen: true, split: true, stop: false });
  // No live terminal (closed, or archived): no Commands nor Improve; archived: no window, no split.
  assert.deepEqual(buttons(sessions.archived, false),
    { commands: false, improve: false, window: false, windowOpen: false, split: false, stop: false });
});

test('in a session\'s own window a pane has no Open in new window', () => {
  const context = page({
    SESSION_WINDOW: { sessionId: 'A' },
    openSessions: new Map([['A', {}]]),
    popOutSession() {},
  });
  const session = { sessionId: 'A', runtime: 'claude' };
  assert.equal(context.tilePaneButtons('A', session, { running: true }).window, false);
});
