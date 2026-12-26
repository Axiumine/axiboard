// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session window: the main window takes a session back or gives it away, a closed window's panes, the
// session window's own page and the header's button. test/session-window.test.js has the rest.
const {
  plain, settle, APP, warningConsole, memoryStorage, element, createElement, reactGlobals, terminalEntry, mainWindow, withTileStore,
} = require('../testing/session-window-rig');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const leaf = id => ({ session: id });
const split = (kind, a, b) => ({ split: kind, ratio: 0.5, a, b });

test('a session window\'s split starts here, unseen, and moves to the window', async () => {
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
  assert.deepEqual(log, [
    ['terminal', 'T2', { show: false }], ['lists'], ['move', 'T2', 7],
    ['terminal', 'T3', { show: false }],
  ]);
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
  assert.ok(!log.some(call => call[0] === 'resize'));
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
  assert.ok(entry.terminal.pending.some(write => write.data.includes('Error: project directory no longer exists')));
  assert.equal(entry.closed, true);
  assert.equal(entry.shadow, false, 'the error is in sight, not under the placeholder');
  assert.equal(entry.element.find('session-popout-placeholder'), null);
  assert.equal(entry.terminal.options.disableStdin, false);
  assert.ok(!log.some(call => call[0] === 'resize'), 'no size for a session that is not here');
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
  assert.deepEqual(log.map(call => call[0]), ['reset', 'openTerminal', 'mcp', 'resize']);
  assert.deepEqual(log.at(-1), ['resize', 'S1', 120, 40]);
  // Shown later: its fit finds the size it has, and xterm does nothing more.
  context.safeFit = target => target.terminal.resize(120, 40);
  context.safeFit(entry);
  assert.deepEqual(log.at(-1), ['resize', 'S1', 120, 40]);
});

test('a terminal made here for a session that comes back hidden waits for its first fit', async () => {
  const { context, listeners, log } = mainWindow({ ids: [] });
  // Opened in its window from a list: the main window never had a terminal of it.
  const session = { sessionId: 'W1', projectPath: APP, runtime: 'claude' };
  context.sessionMap.set('W1', session);
  context.activePtyIds.add('W1');
  context.createTerminalEntry = made => {
    const entry = terminalEntry(made.sessionId, log, {}, { cols: 80, rows: 24 });
    entry.element.rect = { width: 0, height: 0 };
    // terminal-manager.js sizes the PTY on a change of size, unless it is a shadow.
    entry.terminal.onResize(({ cols, rows }) => { if (!entry.shadow) context.api.resizeTerminal(made.sessionId, cols, rows); });
    context.openSessions.set(made.sessionId, entry);
    return entry;
  };
  listeners.owner('W1', 'window', false);
  listeners.owner('W1', 'returning', false);
  await settle();
  assert.ok(!log.some(call => call[0] === 'resize'), "xterm's starting size is no layout's");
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
  const setup = withTileStore((made) => { store = made; });
  const before = context => {
    setup(context);
    for (const [id, a, b, scope] of [['home', 'A', 'B', 'main'], ['old', 'X', 'Y', 'window:X'], ['kept', 'P', 'Q', 'window:back']]) store.set(id, split('row', leaf(a), leaf(b)), scope);
  };
  const layouts = async () => { await new Promise(resolve => setImmediate(resolve)); return plain(store.all().map(l => [l.id, l.scope])); };
  mainWindow({ storage, tabStorage, setup: before });
  assert.deepEqual(await layouts(), [['home', 'main'], ['kept', 'window:back']]);
  // A reload of the same window: the session windows it has are still open.
  store.set('live', split('row', leaf('X'), leaf('Z')), 'window:X');
  mainWindow({ storage, tabStorage, setup });
  assert.deepEqual(await layouts(), [['home', 'main'], ['kept', 'window:back'], ['live', 'window:X']]);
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
    syncTileLayout: id => log.push(['sync', id]),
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
  assert.deepEqual(plain(store.all().map(l => [l.id, l.scope, l.tree])), [
    ['home', 'main', split('row', leaf('A'), split('col', leaf('X'), leaf('Y')))],
  ]);
  assert.equal(log.filter(call => call[0] === 'refresh').length, 1, 'the layout on screen is drawn again, once');
  assert.equal(log.filter(call => call[0] === 'openTerminal').length, 2, 'both come back');
});

test('a session shown alone gets the window\'s layout as its own', async () => {
  const { store, listeners, log } = withLayouts((store, context) => {
    store.set('away', split('row', leaf('X'), leaf('Y')), 'window:X');
    context.activeSessionId = 'X';
    context.openSessions.get('X').element.classList.add('visible');
  });
  listeners.owner('X', 'returning', false);
  await settle();
  assert.deepEqual(plain(store.all().map(l => [l.id, l.scope, l.tree])), [
    ['layout-new', 'main', split('row', leaf('X'), leaf('Y'))],
  ]);
  assert.deepEqual(log.filter(call => call[0] === 'sync'), [['sync', 'X']]);
});

// ---- The session window ----

/** session-window.js in a window opened for `own`, with stubs for app.js and the page. */
function sessionWindow({ own = 'S1', live = [own], sessions = [own], states = [], storage = memoryStorage(), tabStorage = memoryStorage(), setup } = {}) {
  const log = [];
  const listeners = {};
  const timers = [];
  const { warnings, console } = warningConsole();
  let ready = null;
  const on = name => fn => { listeners[name] = fn; };
  const api = {
    sessionWindowRun: async (name, args) => { log.push(['relay', name, plain(args)]); return name !== 'refused'; },
    getSessionStates: async () => states,
    setSessionWindowViewing: () => {},
    onMoveSessionToWindow: on('moved'), onRelayedStartFailed: on('startFailed'),
    onSessionOwnerChanged: on('owner'),
    onProcessExited: on('exited'),
    onTerminalReplayed: on('replayed'),
  };
  const context = vm.createContext({
    console, Map, Set, JSON, Promise, URLSearchParams, Object, Array, Date, ...reactGlobals,
    location: { search: `?sessionWindow=${own}` },
    document: {
      body: element('body'), createElement, hidden: false, getElementById: () => null,
      addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready = fn; },
    },
    localStorage: storage,
    sessionStorage: tabStorage,
    setTimeout: (fn, ms = 0) => timers.push({ fn, ms }),
    clearTimeout: () => {},
    activePtyIds: new Set(live),
    activeSessionId: null,
    openSessions: new Map(),
    sessionMap: new Map(sessions.map(id => [id, { sessionId: id, projectPath: APP, runtime: 'claude' }])),
    tileState: { scope: 'main' },
    persistedTerminalSessions: () => [],
    openSession: async session => {
      log.push(['open', session.sessionId]);
      context.openSessions.set(session.sessionId, { session, closed: false });
      // openSession ends with showSession, as app.js's does.
      context.window.showSession(session.sessionId);
    },
    showSession: id => log.push(['show', id]),
    launchNewSession: async () => { throw new Error('a session window never starts a session itself'); },
    openRawTerminalSession: async (session, opts) => {
      log.push(['reattach', session.sessionId, plain(opts)]);
      return { ok: true, reattached: true };
    },
    navigateSession: () => log.push(['navigate']),
    removeFromSplit: id => log.push(['unsplit', id]),
    destroySession: (id, opts) => { log.push(['destroy', id, plain(opts)]); context.openSessions.delete(id); },
    placeTileSplit: (...args) => log.push(['place', ...plain(args)]),
    // The module imports tileStore and tileCurrentId (R23) where the script checked typeof: an empty store and no re-keys.
    tileStore: () => ({ all: () => [], drop() {}, set() {} }),
    tileCurrentId: id => id,
    close: () => log.push(['close window']),
  });
  context.window = context;
  context.api = api;
  setup?.(context);
  vm.runInContext(legacyScript('session-window.js'), context);
  ready();
  // What waits for the other listeners of an event (app.js's) to run first.
  const later = () => timers.splice(0).filter(timer => !timer.ms).forEach(timer => timer.fn());
  return { context, log, listeners, later, timers, warnings };
}

test('a session window opens its own session and nothing else, in its own layouts', async () => {
  const { context, log } = sessionWindow();
  assert.equal(vm.runInContext('SESSION_WINDOW.sessionId', context), 'S1');
  assert.ok(context.document.body.classList.contains('session-window'));
  await context.startSessionWindow();
  assert.deepEqual(log, [['open', 'S1'], ['show', 'S1']]);
  assert.equal(context.tileState.scope, 'window:S1');
  // Cmd+Shift+[ / ] and Cmd+Arrows would open the sidebar's other sessions here.
  context.navigateSession(1);
  assert.deepEqual(log, [['open', 'S1'], ['show', 'S1']]);
});

test('a session window drops a layout an earlier window of its session left; its reload keeps it', async () => {
  const storage = memoryStorage();
  const tabStorage = memoryStorage();
  let store;
  const setup = withTileStore((made) => { store = made; });
  const first = sessionWindow({ storage, tabStorage, setup });
  store.set('old', split('row', leaf('S1'), leaf('S7')), 'window:S1');
  store.set('other', split('row', leaf('S2'), leaf('S3')), 'window:S2');
  await first.context.startSessionWindow();
  assert.deepEqual(store.all().map(l => l.id), ['other'], 'only its own scope goes');
  // The same window reloaded (its sessionStorage stays): its layout is its own.
  store.set('mine', split('row', leaf('S1'), leaf('S8')), 'window:S1');
  const reloaded = sessionWindow({ storage, tabStorage, setup });
  await reloaded.context.startSessionWindow();
  assert.deepEqual(store.all().map(l => l.id).sort(), ['mine', 'other']);
});

test('a session window opens its session under the id it has now, or closes when it is gone', async () => {
  const storage = memoryStorage({ 'sessionRekeys.v1': JSON.stringify([['N1', 'R1']]) });
  const states = [{ sessionId: 'R1', type: 'cli', runtime: 'codex', projectPath: APP, projectId: 'p', trackId: null, exited: false }];
  const rekeyed = sessionWindow({ own: 'N1', live: ['R1'], sessions: [], states, storage });
  await rekeyed.context.startSessionWindow();
  assert.deepEqual(rekeyed.log[0], ['open', 'R1'], 'not a new session under the old id');
  assert.equal(rekeyed.context.sessionMap.get('R1').runtime, 'codex');

  const gone = sessionWindow({ own: 'N2', live: [], sessions: [] });
  await gone.context.startSessionWindow();
  assert.deepEqual(gone.log, [['close window']]);
});

test('a split in a session window is started by the main window and adopted here before it is placed', async () => {
  const states = [{ sessionId: 'N1', type: 'cli', runtime: 'codex', projectPath: APP, projectId: 'p', trackId: null, exited: false }];
  const { context, log, listeners } = sessionWindow({ states });
  const started = context.launchNewSession({ projectPath: APP, projectId: 'p' }, { runtime: 'codex' }, { focus: false });
  await settle();
  assert.deepEqual(log, [['relay', 'launchNewSession', [{ projectPath: APP, projectId: 'p' }, { runtime: 'codex' }, { focus: false, relayId: 'launch-1' }]]]);
  await listeners.moved('N1');
  assert.equal(await started, 'N1');
  // Adopted without being shown: splitSession places it, and showing it is placeTileSplit's.
  assert.deepEqual(log.slice(1), [['open', 'N1']]);
  assert.equal(context.sessionMap.get('N1').runtime, 'codex');

  // A launch that asks for the focus shows the session once it is here.
  const shown = context.launchNewSession({ projectPath: APP }, { runtime: 'claude' });
  await settle();
  states.push({ sessionId: 'N2', type: 'cli', runtime: 'claude', projectPath: APP, exited: false });
  await listeners.moved('N2');
  assert.equal(await shown, 'N2');
  assert.deepEqual(log.slice(-2), [['open', 'N2'], ['show', 'N2']]);
});

test('a new terminal in a session window is started by the main window; its own reattach here', async () => {
  const { context, log, listeners } = sessionWindow({ sessions: ['S1', 'T2'] });
  const own = await context.openRawTerminalSession({ sessionId: 'S1', type: 'terminal', projectPath: APP });
  assert.deepEqual(plain(own), { ok: true, reattached: true });
  assert.deepEqual(log, [['reattach', 'S1', {}]]);
  const split = context.openRawTerminalSession({ sessionId: 'T2', type: 'terminal', projectPath: APP }, { show: false });
  await settle();
  assert.deepEqual(log[1], ['relay', 'openRawTerminalSession', [{ sessionId: 'T2', type: 'terminal', projectPath: APP }, { show: false }]]);
  await listeners.moved('T2');
  assert.deepEqual(plain(await split), { ok: true, reattached: true });
  assert.deepEqual(log.slice(2), [['open', 'T2']]);
});

test('a start the main window refuses resolves as nothing started, and says so', async () => {
  const { context, log, warnings } = sessionWindow();
  context.api.sessionWindowRun = async () => false;
  assert.equal(await context.launchNewSession({ projectPath: APP }, {}, { focus: false }), undefined);
  const result = await context.openRawTerminalSession({ sessionId: 'T5', type: 'terminal', projectPath: APP }, { show: false });
  assert.equal(result.ok, false);
  assert.deepEqual(log, []);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /refused launchNewSession/);
  assert.match(warnings[1], /refused openRawTerminalSession/);
});

test('a session window says why it closes, or why a start came to nothing', async () => {
  // Main could not be asked which sessions run: the window closes, and the console says why.
  const broken = sessionWindow({ own: 'N2', live: [], sessions: [] });
  broken.context.api.getSessionStates = async () => { throw new Error('no answer from main'); };
  await broken.context.startSessionWindow();
  assert.deepEqual(broken.log, [['close window']]);
  assert.match(broken.warnings.join('\n'), /no answer from main/);
  assert.match(broken.warnings.join('\n'), /N2/);

  // The relay itself failed.
  const { context, warnings, timers } = sessionWindow();
  context.api.sessionWindowRun = async () => { throw new Error('no main window'); };
  assert.equal(await context.launchNewSession({ projectPath: APP }, {}, { focus: false }), undefined);
  assert.match(warnings.join('\n'), /launchNewSession.*no main window/);

  // Sent, but nothing was handed over in time.
  context.api.sessionWindowRun = async () => true;
  const waiting = context.launchNewSession({ projectPath: APP }, {}, { focus: false });
  await settle();
  const limit = vm.runInContext('SESSION_WINDOW_RELAY_MS', context);
  timers.filter(timer => timer.ms === limit).at(-1).fn();
  assert.equal(await waiting, undefined);
  assert.match(warnings.at(-1), /did not hand over/);
});

test('a session another window takes leaves this one; the last one to end closes it', async () => {
  const { context, log, listeners, later } = sessionWindow();
  await context.startSessionWindow();
  context.openSessions.set('S2', { session: { sessionId: 'S2' }, terminal: { options: {} }, closed: false });
  log.length = 0;
  listeners.owner('S2', 'main', false);
  assert.deepEqual(log, [['unsplit', 'S2'], ['destroy', 'S2', { forgetPersisted: false, preserveHistory: true }]]);
  // Events about sessions this window does not show change nothing.
  listeners.owner('S9', 'window', false);
  listeners.owner('S1', 'window', true);
  assert.equal(log.length, 2);
  // Another window's session ending, or one while this window is still opening, closes nothing.
  listeners.exited('S9', 0, null, true);
  later();
  assert.equal(log.length, 2);
  listeners.exited('S1', 0, null, true);
  context.openSessions.delete('S1');
  later();
  assert.deepEqual(log.slice(2), [['close window']]);
});

// ---- #terminal-header's button (views/tiles/tile-view.ts) ----

test('for a session in its own window the header offers Show window, and none in a session window', () => {
  const log = [];
  const entry = { session: { sessionId: 'S1', projectPath: APP }, shadow: false };
  const context = vm.createContext({
    console, Map, Set, JSON,
    activeSessionId: 'S1',
    openSessions: new Map([['S1', entry]]),
    sessionMap: new Map([['S1', entry.session]]),
    popOutSession: id => log.push(['open', id]),
    showSessionWindow: id => log.push(['show', id]),
  });
  vm.runInContext(legacyScript('tile-view.js'), context);
  const button = () => ({ hidden: true, title: '', setAttribute(name, value) { this[name] = value; } });
  const state = vm.runInContext('tileState', context);
  state.headerSplit = button();
  state.headerPopOut = button();
  const header = () => ({ hidden: state.headerPopOut.hidden, title: state.headerPopOut.title, label: state.headerPopOut['aria-label'] });

  context.refreshTileHeaderButtons();
  assert.deepEqual(header(), { hidden: false, title: 'Open in new window', label: 'Open in new window' });
  context.popOutFromHeader();
  // Its window has it: the button brings that window forward, as the menus' Show window does.
  entry.shadow = true;
  context.refreshTileHeaderButtons();
  assert.deepEqual(header(), { hidden: false, title: 'Show window', label: 'Show window' });
  context.popOutFromHeader();
  assert.deepEqual(log, [['open', 'S1'], ['show', 'S1']]);

  // A session window shows its sessions in a window already.
  vm.runInContext('var SESSION_WINDOW = { sessionId: "S1" }', context);
  context.refreshTileHeaderButtons();
  assert.equal(state.headerPopOut.hidden, true);
});
