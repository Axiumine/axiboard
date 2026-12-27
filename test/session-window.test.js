// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session in a window of its own: the window's side (views/session-window/session-window.ts; session-window.js was its
// classic script) and the main window's (host.ts; session-window-host.js), run in a vm around
// fake terminals and a stubbed page. Main's side is test/session-windows.test.js.
//
// The traps the spike found (task 0): a terminal that reattaches a live session
// gets the session's buffer replayed, and xterm answers again every terminal
// query in it (cursor position, device attributes), typing stale replies into
// the program; and the window that lost a session must answer nothing more.
// The replay's chunks can come after open-terminal's answer (in the app, a
// session window got 1 of 229 before it): the end of the replay is main's own
// event, terminal-replayed, sent after the chunks on the same path.
const { plain, settle, APP, warningConsole, memoryStorage, element, createElement, reactGlobals, terminalEntry, mainWindow } = require('./helpers/session-window-rig');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

// ---- Every window: the replies a reattach would type again ----

function replayWindow({ live = [] } = {}) {
  const log = [];
  const timers = [];
  const listeners = {};
  const { warnings, console } = warningConsole();
  const context = vm.createContext({
    console,
    Map,
    Set,
    JSON,
    Promise,
    URLSearchParams,
    ...reactGlobals,
    location: { search: '' },
    document: { body: element('body'), createElement, addEventListener() {} },
    localStorage: memoryStorage(),
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout: () => {},
    activePtyIds: new Set(live),
    openSessions: new Map(),
    flushTerminalBuffer: (id) => log.push(['flush', id]),
  });
  context.window = context;
  context.api = {
    onTerminalReplayed: (fn) => {
      listeners.replayed = fn;
    },
  };
  vm.runInContext(legacyScript('session-window.js'), context);
  return { context, log, timers, listeners, warnings };
}

test('a reattach answers nothing until xterm has read the whole replay', () => {
  const { context, log, listeners } = replayWindow({ live: ['S1'] });
  const entry = terminalEntry('S1', log);
  context.openSessions.set('S1', entry);
  // createTerminalEntry's hook: the session is live, so a replay is coming.
  context.beginTerminalReplay(entry);
  assert.equal(entry.terminal.options.disableStdin, true);
  // open-terminal answered before the replay's chunks came in: still waiting for them.
  context.endTerminalReplay(entry, { ok: true, reattached: true });
  assert.deepEqual(log, []);
  assert.equal(entry.terminal.options.disableStdin, true);
  // The end of the replay: what is buffered is written now, and read before the terminal answers again.
  listeners.replayed('S1');
  assert.deepEqual(log, [['flush', 'S1']]);
  assert.equal(entry.terminal.options.disableStdin, true, 'still reading the replay');
  entry.terminal.parse();
  assert.equal(entry.terminal.options.disableStdin, false, 'live output is answered again');
  assert.equal(entry.replaying, false);
});

test('a replay that ends before open-terminal answers is read the same way', () => {
  const { context, log, listeners } = replayWindow({ live: ['S1'] });
  const entry = terminalEntry('S1', log);
  context.openSessions.set('S1', entry);
  context.beginTerminalReplay(entry);
  listeners.replayed('S1');
  entry.terminal.parse();
  assert.equal(entry.terminal.options.disableStdin, false);
  context.endTerminalReplay(entry, { ok: true, reattached: true });
  assert.deepEqual(log, [['flush', 'S1']], 'the answer changes nothing more');
  assert.equal(entry.terminal.options.disableStdin, false);
  // A replay this window did not wait for (a phone's reattach) holds nothing.
  const other = terminalEntry('S2', log);
  context.openSessions.set('S2', other);
  listeners.replayed('S2');
  assert.deepEqual(log, [['flush', 'S1']]);
  assert.equal(other.terminal.pending.length, 0);
});

test('a new session, or one that started instead of reattaching, answers at once', () => {
  const { context, log } = replayWindow({ live: ['S1'] });
  // A new session: nothing is replayed, its CLI's first queries are answered.
  const fresh = terminalEntry('N1', log);
  context.beginTerminalReplay(fresh);
  assert.equal(fresh.terminal.options.disableStdin, false);
  context.endTerminalReplay(fresh, { ok: true });
  assert.deepEqual(log, []);
  // It had ended meanwhile: main started it again, with no replay.
  const ended = terminalEntry('S1', log);
  context.beginTerminalReplay(ended);
  context.endTerminalReplay(ended, { ok: true, reattached: false });
  assert.equal(ended.terminal.options.disableStdin, false);
  assert.deepEqual(log, []);
});

test('a window adopting a session it does not know is live yet holds its replies too', () => {
  const { context, log, timers } = replayWindow();
  const entry = terminalEntry('M1', log);
  vm.runInContext("replayExpected.add('M1')", context);
  context.beginTerminalReplay(entry);
  assert.equal(entry.terminal.options.disableStdin, true);
  // A reattach that never answers does not keep the terminal mute for good.
  const limit = timers.at(-1);
  assert.equal(limit.ms, vm.runInContext('REPLAY_HOLD_MS', context));
  limit.fn();
  assert.equal(entry.terminal.options.disableStdin, false);
});

test('a shadow answers nothing, before a replay or after it', () => {
  const { context, log, listeners } = replayWindow({ live: ['S1'] });
  const entry = terminalEntry('S1', log);
  context.openSessions.set('S1', entry);
  entry.shadow = true;
  context.muteTerminalInput(entry);
  assert.equal(entry.terminal.options.disableStdin, true);
  context.beginTerminalReplay(entry);
  context.endTerminalReplay(entry, { ok: true, reattached: true });
  listeners.replayed('S1');
  entry.terminal.parse();
  assert.equal(entry.terminal.options.disableStdin, true, 'the replay ended, the session is still elsewhere');
  entry.shadow = false;
  context.muteTerminalInput(entry);
  assert.equal(entry.terminal.options.disableStdin, false);
});

test('a terminal whose replies cannot be held says so', () => {
  const { context, log, warnings } = replayWindow({ live: ['S1'] });
  const entry = terminalEntry('S1', log);
  Object.defineProperty(entry.terminal, 'options', {
    get() {
      throw new Error('terminal disposed');
    },
  });
  context.beginTerminalReplay(entry);
  assert.match(warnings.join('\n'), /terminal disposed/);
});

// The placeholder is a jsdom element (React draws its children): the text of its leaves, as the fake's tree gave it.
const texts = (el) => [...el.querySelectorAll('*')].filter((node) => !node.children.length).map((node) => node.textContent);

test('a session that moves to a window leaves a quiet shadow here under its placeholder', async () => {
  const { listeners, entries, log } = mainWindow();
  const entry = entries.get('S1');
  listeners.owner('S1', 'window', false);
  assert.equal(entry.shadow, true);
  assert.equal(entry.terminal.options.disableStdin, true, 'the shadow answers nothing');
  assert.ok(entry.element.classList.contains('popped-out'));
  const placeholder = entry.element.find('session-popout-placeholder');
  assert.ok(placeholder, 'the placeholder is in the container, wherever the container is');
  assert.deepEqual(texts(placeholder), ['In its own window', 'Bring back', 'Show window']);
  // Nothing dropped on it reaches the session.
  assert.equal(placeholder.dispatch('drop'), true);
  // Shown again by a second move, it is still one placeholder.
  listeners.owner('S1', 'window', false);
  assert.equal(entry.element.children.filter((el) => el.className === 'session-popout-placeholder').length, 1);
  placeholder.find('session-popout-show').click();
  await settle();
  assert.deepEqual(log, [['focus', 'S1']]);
});

test('a session that comes back is reset, reattached quietly and sized to its terminal here', async () => {
  const { listeners, entries, log } = mainWindow();
  const entry = entries.get('S1');
  listeners.owner('S1', 'window', false);
  log.length = 0;
  // Its window closed.
  listeners.owner('S1', 'returning', false);
  await settle();
  assert.deepEqual(log, [['reset'], ['openTerminal', 'S1', APP, false, null], ['mcp', 'S1', true], ['fit'], ['resize', 'S1', 120, 40]]);
  listeners.replayed('S1');
  assert.deepEqual(log.at(-1), ['flush', 'S1']);
  assert.equal(entry.shadow, false);
  assert.ok(!entry.element.classList.contains('popped-out'));
  assert.equal(entry.element.find('session-popout-placeholder'), null);
  assert.equal(entry.terminal.options.disableStdin, true, 'reading the replay');
  entry.terminal.parse();
  assert.equal(entry.terminal.options.disableStdin, false);
});

test('a plain terminal comes back with its folder, project and track', async () => {
  const { listeners, entries, log } = mainWindow();
  Object.assign(entries.get('S1').session, { type: 'terminal', projectId: 'p', trackId: 't' });
  listeners.owner('S1', 'returning', false);
  await settle();
  assert.deepEqual(log[1], ['openTerminal', 'S1', APP, true, { type: 'terminal', projectId: 'p', trackId: 't' }]);
});

test('Bring back closes the window; with no window left it reattaches here', async () => {
  const closing = mainWindow();
  closing.listeners.owner('S1', 'window', false);
  closing.entries.get('S1').element.find('session-popout-back').click();
  await settle();
  assert.deepEqual(closing.log, [['close', 'S1']], 'the window closing brings it back (returning)');

  const gone = mainWindow({ closes: false });
  gone.listeners.owner('S1', 'window', false);
  // It had ended here once (its exit banner) before its window resumed it.
  gone.entries.get('S1').closed = true;
  await gone.context.bringBackSession('S1');
  assert.deepEqual(
    gone.log.map((call) => call[0]),
    ['close', 'reset', 'openTerminal', 'mcp', 'fit', 'resize'],
  );
  assert.equal(gone.entries.get('S1').closed, false, 'its terminal here is the live one again');
});

test('a shadow under its placeholder holds no WebGL context here', () => {
  const { context, listeners, entries, log } = mainWindow({ ids: ['S1', 'S2'] });
  context.terminalGpu = { hold: (id, held, terminal) => log.push(['gpu', id, held, terminal === entries.get(id).terminal]) };
  listeners.owner('S1', 'window', false);
  assert.deepEqual(log, [['gpu', 'S1', true, true]]);
  listeners.owner('S1', 'main', true);
  assert.deepEqual(log.at(-1), ['gpu', 'S1', false, true]);
  // Ended in its window: the terminal here shows how, so it draws again.
  listeners.owner('S2', 'window', false);
  log.length = 0;
  listeners.exited('S2', 1, null, false);
  assert.deepEqual(log, [['gpu', 'S2', false, true]]);
});

test('the main window takes a session back, or loses it to its end, and the placeholder goes', () => {
  const { listeners, entries } = mainWindow({ ids: ['S1', 'S2'] });
  listeners.owner('S1', 'window', false);
  listeners.owner('S2', 'window', false);
  listeners.owner('S1', 'main', true);
  assert.equal(entries.get('S1').shadow, false);
  assert.ok(!entries.get('S1').element.classList.contains('popped-out'));
  listeners.exited('S2', 1, null, false);
  assert.equal(entries.get('S2').shadow, false, 'a session that ended is in no window');
  assert.equal(entries.get('S2').element.find('session-popout-placeholder'), null);
});

test('the menus offer Open in new window, or Show window and Bring back', async () => {
  const { context, listeners, log } = mainWindow();
  const labels = (session) => plain(context.sessionWindowMenuItems(session)).map((item) => item.label);
  const session = context.sessionMap.get('S1');
  assert.deepEqual(labels(session), ['Open in new window']);
  context.sessionWindowMenuItems(session)[0].onClick();
  await settle();
  assert.deepEqual(log, [['open', 'S1']]);
  listeners.owner('S1', 'window', false);
  assert.deepEqual(labels(session), ['Show window', 'Bring back']);
  assert.deepEqual(labels({ ...session, archived: 1 }), []);
  assert.deepEqual(labels(null), []);
});
