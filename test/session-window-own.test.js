// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session window: the main window takes a session back or gives it away, a closed window's panes, the
// session window's own page and the header's button. test/session-window.test.js has the rest.
const { plain, settle, APP, memoryStorage, terminalEntry, mainWindow, withTileStore } = require('./helpers/session-window-rig');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { split, leaf, sessionWindow } = require('./helpers/session-window-own-world');

test("a session window's split starts here, unseen, and moves to the window", async () => {
  const { context, listeners, log } = mainWindow();
  context.launchNewSession = async (project, options, opts) => {
    log.push(['launch', plain(project), plain(options), plain(opts)]);
    return 'N1';
  };
  await listeners.run('launchNewSession', [{ projectPath: APP, projectId: 'p' }, { runtime: 'codex' }, { focus: true }], 7);
  assert.deepEqual(log, [
    ['launch', { projectPath: APP, projectId: 'p' }, { runtime: 'codex' }, { focus: false }],
    ['move', 'N1', 7],
  ]);

  log.length = 0;
  context.openRawTerminalSession = async (session, opts) => {
    log.push(['terminal', session.sessionId, plain(opts)]);
    return { ok: session.sessionId === 'T2' };
  };
  context.loadProjects = () => log.push(['lists']);
  await listeners.run('openRawTerminalSession', [{ sessionId: 'T2', type: 'terminal', projectPath: APP }, { show: true }], 7);
  await listeners.run('openRawTerminalSession', [{ sessionId: 'T3', type: 'terminal', projectPath: APP }, { show: false }], 7);
  await listeners.run('openSession', [{ sessionId: 'S9' }], 7);
  assert.deepEqual(log, [['terminal', 'T2', { show: false }], ['lists'], ['move', 'T2', 7], ['terminal', 'T3', { show: false }]]);
});

test('a terminal started here for a session window waits for its first fit when it comes back hidden', async () => {
  const { context, listeners, log } = mainWindow({ ids: ['T2'] });
  const laidOut = context.openSessions.get('T2');
  context.launchNewSession = async () => {
    const entry = terminalEntry('N1', log, {}, { cols: 80, rows: 24 });
    entry.element.rect = { width: 0, height: 0 };
    context.openSessions.set('N1', entry);
    context.sessionMap.set('N1', entry.session);
    context.activePtyIds.add('N1');
    return 'N1';
  };
  context.openRawTerminalSession = async () => ({ ok: true });
  context.loadProjects = () => {};
  await listeners.run('launchNewSession', [{ projectPath: APP }, {}, {}], 7);
  await listeners.run('openRawTerminalSession', [{ sessionId: 'T2', type: 'terminal', projectPath: APP }, {}], 7);
  assert.equal(context.openSessions.get('N1').unfitted, true);
  assert.equal(laidOut.unfitted, undefined, 'a terminal it already had keeps counting as laid out');
  log.length = 0;
  listeners.owner('N1', 'window', false);
  listeners.owner('N1', 'returning', false);
  await settle();
  assert.ok(!log.some((call) => call[0] === 'resize'));
});

test('a session whose id changes is found under its new id by a window opening for the old one', () => {
  const { context, listeners } = mainWindow();
  listeners.detected('N1', 'R1');
  listeners.forked('R1', 'F1');
  assert.equal(context.currentSessionId('N1'), 'F1');
  assert.equal(context.currentSessionId('S1'), 'S1');
});

test('a session that cannot come back says why, in its terminal here', async () => {
  const { context, listeners, entries, log, warnings } = mainWindow();
  context.api.openTerminal = async () => ({ ok: false, error: 'project directory no longer exists' });
  const entry = entries.get('S1');
  listeners.owner('S1', 'window', false);
  listeners.owner('S1', 'returning', false);
  await settle();
  assert.ok(entry.terminal.pending.some((write) => write.data.includes('Error: project directory no longer exists')));
  assert.equal(entry.closed, true);
  assert.equal(entry.shadow, false, 'the error is in sight, not under the placeholder');
  assert.equal(entry.element.find('session-popout-placeholder'), null);
  assert.equal(entry.terminal.options.disableStdin, false);
  assert.ok(!log.some((call) => call[0] === 'resize'), 'no size for a session that is not here');
  assert.match(warnings.join('\n'), /Bring back.*S1.*project directory no longer exists/);
});

// A session brought back while it is not on screen here: the PTY still has its
// window's size (wider: that window has no sidebar). The terminal here keeps
// the size its layout last gave it, and the fit that shows it again, to that
// same size, does nothing in xterm: the PTY must take that size at once.
test('Bring back sizes the PTY from the terminal here, also while it is hidden', async () => {
  const { context, listeners, entries, log } = mainWindow();
  const entry = entries.get('S1');
  entry.element.rect = { width: 0, height: 0 };
  listeners.owner('S1', 'window', false);
  listeners.owner('S1', 'returning', false);
  await settle();
  assert.deepEqual(
    log.map((call) => call[0]),
    ['reset', 'openTerminal', 'mcp', 'resize'],
  );
  assert.deepEqual(log.at(-1), ['resize', 'S1', 120, 40]);
  // Shown later: its fit finds the size it has, and xterm does nothing more.
  context.safeFit = (target) => target.terminal.resize(120, 40);
  context.safeFit(entry);
  assert.deepEqual(log.at(-1), ['resize', 'S1', 120, 40]);
});

test('a terminal made here for a session that comes back hidden waits for its first fit', async () => {
  const { context, listeners, log } = mainWindow({ ids: [] });
  // Opened in its window from a list: the main window never had a terminal of it.
  const session = { sessionId: 'W1', projectPath: APP, runtime: 'claude' };
  context.sessionMap.set('W1', session);
  context.activePtyIds.add('W1');
  context.createTerminalEntry = (made) => {
    const entry = terminalEntry(made.sessionId, log, {}, { cols: 80, rows: 24 });
    entry.element.rect = { width: 0, height: 0 };
    // terminal-manager.js sizes the PTY on a change of size, unless it is a shadow.
    entry.terminal.onResize(({ cols, rows }) => {
      if (!entry.shadow) context.api.resizeTerminal(made.sessionId, cols, rows);
    });
    context.openSessions.set(made.sessionId, entry);
    return entry;
  };
  listeners.owner('W1', 'window', false);
  listeners.owner('W1', 'returning', false);
  await settle();
  assert.ok(!log.some((call) => call[0] === 'resize'), "xterm's starting size is no layout's");
  // Its first fit changes that size, and the PTY follows.
  context.openSessions.get('W1').terminal.resize(150, 45);
  assert.deepEqual(log.at(-1), ['resize', 'W1', 150, 45]);
  // Fitted once, it counts as laid out: another hidden return sizes the PTY from it.
  log.length = 0;
  listeners.owner('W1', 'window', false);
  listeners.owner('W1', 'returning', false);
  await settle();
  assert.deepEqual(log.at(-1), ['resize', 'W1', 150, 45]);
});

test('a session resumed in a window is live there: its ended terminal here is not reopened over it', () => {
  const { listeners, entries } = mainWindow();
  // It had died here (its exit banner), and its window resumed it.
  entries.get('S1').closed = true;
  listeners.owner('S1', 'window', false);
  assert.equal(entries.get('S1').closed, false);
});

test('the window layouts an earlier run left go when the main window first loads, but those of the windows that come back; its reload keeps them', async () => {
  const storage = memoryStorage();
  const tabStorage = memoryStorage();
  let store;
  const setup = withTileStore((made) => {
    store = made;
  });
  const before = (context) => {
    setup(context);
    for (const [id, a, b, scope] of [
      ['home', 'A', 'B', 'main'],
      ['old', 'X', 'Y', 'window:X'],
      ['kept', 'P', 'Q', 'window:back'],
    ])
      store.set(id, split('row', leaf(a), leaf(b)), scope);
  };
  const layouts = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    return plain(store.all().map((l) => [l.id, l.scope]));
  };
  mainWindow({ storage, tabStorage, setup: before });
  assert.deepEqual(await layouts(), [
    ['home', 'main'],
    ['kept', 'window:back'],
  ]);
  // A reload of the same window: the session windows it has are still open.
  store.set('live', split('row', leaf('X'), leaf('Z')), 'window:X');
  mainWindow({ storage, tabStorage, setup });
  assert.deepEqual(await layouts(), [
    ['home', 'main'],
    ['kept', 'window:back'],
    ['live', 'window:X'],
  ]);
});

// ---- A closed window's panes come back into the main window's layouts ----

function withLayouts(setup) {
  const harness = mainWindow({ ids: ['A', 'X', 'Y'] });
  const { context, log } = harness;
  vm.runInContext(legacyScript('tile-layout-model.js'), context);
  const store = vm.runInContext('createTileStore(localStorage)', context);
  Object.assign(context, {
    tileStore: () => store,
    newTileLayoutId: () => 'layout-new',
    tileState: { layoutId: null, tree: null },
    refreshTileView: () => log.push(['refresh']),
    syncTileLayout: (id) => log.push(['sync', id]),
  });
  setup(store, context);
  return { ...harness, store };
}

test('closing the window puts its panes in place of the placeholder', async () => {
  const { store, listeners, log } = withLayouts((store, context) => {
    store.set('home', split('row', leaf('A'), leaf('X')), 'main');
    store.set('away', split('col', leaf('X'), leaf('Y')), 'window:X');
    Object.assign(context.tileState, { layoutId: 'home', tree: split('row', leaf('A'), leaf('X')) });
  });
  listeners.owner('X', 'returning', false);
  listeners.owner('Y', 'returning', false);
  await settle();
  assert.deepEqual(plain(store.all().map((l) => [l.id, l.scope, l.tree])), [['home', 'main', split('row', leaf('A'), split('col', leaf('X'), leaf('Y')))]]);
  assert.equal(log.filter((call) => call[0] === 'refresh').length, 1, 'the layout on screen is drawn again, once');
  assert.equal(log.filter((call) => call[0] === 'openTerminal').length, 2, 'both come back');
});

test("a session shown alone gets the window's layout as its own", async () => {
  const { store, listeners, log } = withLayouts((store, context) => {
    store.set('away', split('row', leaf('X'), leaf('Y')), 'window:X');
    context.activeSessionId = 'X';
    context.openSessions.get('X').element.classList.add('visible');
  });
  listeners.owner('X', 'returning', false);
  await settle();
  assert.deepEqual(plain(store.all().map((l) => [l.id, l.scope, l.tree])), [['layout-new', 'main', split('row', leaf('X'), leaf('Y'))]]);
  assert.deepEqual(
    log.filter((call) => call[0] === 'sync'),
    [['sync', 'X']],
  );
});

test('a session window opens its own session and nothing else, in its own layouts', async () => {
  const { context, log } = sessionWindow();
  assert.equal(vm.runInContext('SESSION_WINDOW.sessionId', context), 'S1');
  assert.ok(context.document.body.classList.contains('session-window'));
  await context.startSessionWindow();
  assert.deepEqual(log, [
    ['open', 'S1'],
    ['show', 'S1'],
  ]);
  assert.equal(context.tileState.scope, 'window:S1');
  // Cmd+Shift+[ / ] and Cmd+Arrows would open the sidebar's other sessions here.
  context.navigateSession(1);
  assert.deepEqual(log, [
    ['open', 'S1'],
    ['show', 'S1'],
  ]);
});
