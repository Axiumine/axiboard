// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of session-window-own.test.js.

const { plain, settle, APP, memoryStorage, withTileStore } = require('./helpers/session-window-rig');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { sessionWindow, split, leaf } = require('./helpers/session-window-own-world');

test('a session window drops a layout an earlier window of its session left; its reload keeps it', async () => {
  const storage = memoryStorage();
  const tabStorage = memoryStorage();
  let store;
  const setup = withTileStore((made) => {
    store = made;
  });
  const first = sessionWindow({ storage, tabStorage, setup });
  store.set('old', split('row', leaf('S1'), leaf('S7')), 'window:S1');
  store.set('other', split('row', leaf('S2'), leaf('S3')), 'window:S2');
  await first.context.startSessionWindow();
  assert.deepEqual(
    store.all().map((l) => l.id),
    ['other'],
    'only its own scope goes',
  );
  // The same window reloaded (its sessionStorage stays): its layout is its own.
  store.set('mine', split('row', leaf('S1'), leaf('S8')), 'window:S1');
  const reloaded = sessionWindow({ storage, tabStorage, setup });
  await reloaded.context.startSessionWindow();
  assert.deepEqual(
    store
      .all()
      .map((l) => l.id)
      .sort(),
    ['mine', 'other'],
  );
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
  assert.deepEqual(log.slice(-2), [
    ['open', 'N2'],
    ['show', 'N2'],
  ]);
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
  broken.context.api.getSessionStates = async () => {
    throw new Error('no answer from main');
  };
  await broken.context.startSessionWindow();
  assert.deepEqual(broken.log, [['close window']]);
  assert.match(broken.warnings.join('\n'), /no answer from main/);
  assert.match(broken.warnings.join('\n'), /N2/);

  // The relay itself failed.
  const { context, warnings, timers } = sessionWindow();
  context.api.sessionWindowRun = async () => {
    throw new Error('no main window');
  };
  assert.equal(await context.launchNewSession({ projectPath: APP }, {}, { focus: false }), undefined);
  assert.match(warnings.join('\n'), /launchNewSession.*no main window/);

  // Sent, but nothing was handed over in time.
  context.api.sessionWindowRun = async () => true;
  const waiting = context.launchNewSession({ projectPath: APP }, {}, { focus: false });
  await settle();
  const limit = vm.runInContext('SESSION_WINDOW_RELAY_MS', context);
  timers
    .filter((timer) => timer.ms === limit)
    .at(-1)
    .fn();
  assert.equal(await waiting, undefined);
  assert.match(warnings.at(-1), /did not hand over/);
});

test('a session another window takes leaves this one; the last one to end closes it', async () => {
  const { context, log, listeners, later } = sessionWindow();
  await context.startSessionWindow();
  context.openSessions.set('S2', { session: { sessionId: 'S2' }, terminal: { options: {} }, closed: false });
  log.length = 0;
  listeners.owner('S2', 'main', false);
  assert.deepEqual(log, [
    ['unsplit', 'S2'],
    ['destroy', 'S2', { forgetPersisted: false, preserveHistory: true }],
  ]);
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
    console,
    Map,
    Set,
    JSON,
    activeSessionId: 'S1',
    openSessions: new Map([['S1', entry]]),
    sessionMap: new Map([['S1', entry.session]]),
    popOutSession: (id) => log.push(['open', id]),
    showSessionWindow: (id) => log.push(['show', id]),
  });
  vm.runInContext(legacyScript('tile-view.js'), context);
  const button = () => ({
    hidden: true,
    title: '',
    setAttribute(name, value) {
      this[name] = value;
    },
  });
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
  assert.deepEqual(log, [
    ['open', 'S1'],
    ['show', 'S1'],
  ]);

  // A session window shows its sessions in a window already.
  vm.runInContext('var SESSION_WINDOW = { sessionId: "S1" }', context);
  context.refreshTileHeaderButtons();
  assert.equal(state.headerPopOut.hidden, true);
});
