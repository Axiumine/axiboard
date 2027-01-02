// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { legacyScript, rendererScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

// R22a: app.js's activity functions and its IPC listeners are now app/shell/activity.ts and ipc.ts, run here as one
// classic script (they read the page's globals by bare name, so the context's stubs are what they find). startIpc
// registers every listener of the shell (the old slice began at onTerminalNotification), so the stub api has the others.
const shell = rendererScript({
  modules: ['app/shell/activity', 'app/shell/ipc'],
  names: ['forEachSessionItem', 'isSessionSeen', 'setActivity', 'clearUnread', 'markUnread', 'clearNotifications', 'setSubagentActivity', 'bumpSessionEvent', 'sessionEventTime', 'saveSessionNotices', 'startIpc'],
});
const { installProjectHelpers } = require('../testing/project-helpers-vm');

function harness() {
  const rows = new Map();
  const listeners = {};
  const events = [];
  // bumpSessionEvent is in the same module as setActivity now, so its real code runs: it is the only writer of a
  // positive time into sessionEventTimes here (the turn-start pin writes the row's own sort time, 0 for these
  // sessions), and `events` records those writes as the stubbed bumpSessionEvent did.
  class EventTimes extends Map {
    set(id, time) {
      if (time > 0) events.push(id);
      return super.set(id, time);
    }
  }
  const context = vm.createContext({
    attentionSessions: new Set(),
    responseReadySessions: new Set(),
    sessionBusyState: new Map(),
    sessionSubagentState: new Map(),
    sessionMap: new Map(),
    activePtyIds: new Set(),
    pendingSessions: new Map(),
    sessionEventTimes: new EventTimes(),
    activeSessionId: null,
    terminalHeaderPtyTitle: null,
    windowOnScreen: true,
    remoteViewing: new Set(),
    PROJECT_WINDOW: null,
    SESSION_WINDOW: null,
    SESSION_NOTICES_KEY: 'sessionNotices',
    document: { querySelectorAll: (selector) => rows.get(selector.match(/data-session-id="([^"]+)"/)?.[1]) || [] },
    window: {
      api: {
        publishSessionNotices() {},
        onTerminalData: () => {},
        onSessionDetected: () => {},
        onSessionForked: () => {},
        onProcessExited: () => {},
        onTerminalNotification: (callback) => {
          listeners.notice = callback;
        },
        onCliBusyState: (callback) => {
          listeners.busy = callback;
        },
        onCliSubagentState: (callback) => {
          listeners.subagent = callback;
        },
        onSessionContext: () => {},
        onSessionQuiet: () => {},
        onSessionAwaiting: () => {},
        getSessionStates: async () => [],
        onWindowVisibility: (callback) => {
          listeners.visibility = callback;
        },
        onRemoteViewing: (callback) => {
          listeners.remoteViewing = callback;
        },
        onRemoteMarkRead: (callback) => {
          listeners.remoteMarkRead = callback;
        },
      },
    },
  });
  // isSessionRunning, now in views/sidebar/sessions/model.ts: the script that stands for the deleted sidebar.js.
  vm.runInContext(legacyScript('sidebar.js'), context);
  // sessionState ... updateProjectStatusDots, now views/projects/helpers.ts.
  installProjectHelpers(context);
  context.updateProjectStatusDots = () => {};
  vm.runInContext(shell, context);
  vm.runInContext('startIpc()', context);
  const add = (id, type = 'claude') => {
    const session = { sessionId: id, type };
    context.sessionMap.set(id, session);
    context.activePtyIds.add(id);
    // Both the Sessions tab and Projects pane receive the same update.
    const copies = Array.from({ length: 2 }, () => {
      const classes = new Set();
      return {
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
          contains: (name) => classes.has(name),
          toggle: (name, enabled) => (enabled ? classes.add(name) : classes.delete(name)),
        },
      };
    });
    rows.set(id, copies);
    return session;
  };
  return { state: context, add, rows, listeners, events };
}

test('marking a working session unread preserves its activity and both spinners', () => {
  const { state, add, rows, listeners } = harness();
  const session = add('working');
  listeners.busy('working', true);
  state.markUnread('working');
  assert.equal(state.sessionBusyState.get('working'), true);
  assert.equal(state.responseReadySessions.has('working'), true);
  assert.equal(state.sessionActivity(session), 'running');
  for (const row of rows.get('working')) {
    assert.equal(row.classList.contains('cli-busy'), true);
    assert.equal(row.classList.contains('response-ready'), true);
  }
  listeners.busy('working', true);
  assert.equal(state.responseReadySessions.has('working'), true, 'duplicate activity preserves the reminder');
});

test('marking a busy session read clears only the reminder', () => {
  const { state, add, listeners, rows } = harness();
  const session = add('working');
  listeners.busy('working', true);
  state.markUnread('working');
  state.clearUnread('working');
  assert.equal(state.sessionActivity(session), 'running');
  for (const row of rows.get('working')) {
    assert.equal(row.classList.contains('response-ready'), false);
    assert.equal(row.classList.contains('cli-busy'), true);
  }
});

test('a manually unread session becomes ready on completion and clears unread on a new turn', () => {
  const { state, add, listeners, rows, events } = harness();
  const session = add('working');
  listeners.busy('working', true);
  state.markUnread('working');
  listeners.busy('working', false);
  assert.equal(state.sessionBusyState.get('working'), false);
  assert.equal(state.sessionActivity(session), 'ready');
  assert.deepEqual(events, ['working']);
  for (const row of rows.get('working')) assert.equal(row.classList.contains('cli-busy'), false);
  listeners.busy('working', false);
  assert.deepEqual(events, ['working'], 'repeated idle signals do not move the session again');
  listeners.busy('working', true);
  assert.equal(state.sessionActivity(session), 'running');
  assert.equal(state.responseReadySessions.has('working'), false);
});

test('completion notifications still end busy activity, including an already unread session', () => {
  for (const unread of [false, true]) {
    const { state, add, listeners } = harness();
    const session = add('working');
    listeners.busy('working', true);
    if (unread) state.markUnread('working');
    listeners.notice('working', 'Finished', 'idle');
    assert.equal(state.sessionBusyState.get('working'), false);
    assert.equal(state.sessionActivity(session), 'ready');
  }
});

test('quick completion without a busy frame is unread only when unfocused', () => {
  for (const focused of [false, true]) {
    const { state, add, listeners } = harness();
    const session = add('quick');
    if (focused) state.activeSessionId = 'quick';
    listeners.notice('quick', 'Finished', 'idle');
    assert.equal(state.sessionActivity(session), focused ? 'idle' : 'ready');
  }
});

test('a terminal working alongside an unread session rolls up as running in either order', () => {
  const { state, add, listeners } = harness();
  const terminal = add('terminal', 'terminal');
  const unread = add('unread');
  state.markUnread('unread');
  listeners.busy('terminal', true);
  assert.equal(state.groupState([terminal, unread]), 'running');
  assert.equal(state.groupState([unread, terminal]), 'running');
  listeners.busy('terminal', false);
  assert.equal(state.groupState([terminal, unread]), 'ready');
});

test('needs-you takes priority over working and unread on sessions and projects', () => {
  const { state, add, listeners } = harness();
  const session = add('working');
  const other = add('other');
  listeners.busy('working', true);
  state.markUnread('working');
  listeners.notice('working', 'Permission requested', 'attention');
  assert.equal(state.sessionActivity(session), 'attention');
  listeners.busy('other', true);
  assert.equal(state.groupState([other, session]), 'attention');
});

test('pending terminals roll up as running before the PTY poll, exited ones do not', () => {
  const { state, add, listeners } = harness();
  const terminal = add('terminal', 'terminal');
  state.activePtyIds.clear();
  state.pendingSessions.set('terminal', { exited: false });
  listeners.busy('terminal', true);
  assert.equal(state.groupState([terminal]), 'running');
  state.pendingSessions.get('terminal').exited = true;
  assert.equal(state.groupState([terminal]), '');
});

test('the session open in a hidden window is marked when it finishes or asks', () => {
  const { state, add, listeners } = harness();
  const session = add('open');
  state.activeSessionId = 'open';
  listeners.busy('open', true);
  listeners.busy('open', false);
  assert.equal(state.sessionActivity(session), 'idle', 'on screen: seen');
  listeners.visibility(false);
  listeners.busy('open', true);
  listeners.busy('open', false);
  assert.equal(state.sessionActivity(session), 'ready');
  listeners.notice('open', 'Permission requested', 'attention');
  assert.equal(state.attentionSessions.has('open'), true);
  listeners.visibility(true);
  assert.equal(state.attentionSessions.has('open'), false, 'back on screen: the open session is seen');
  assert.equal(state.sessionActivity(session), 'idle');
  listeners.notice('open', 'Finished', 'idle');
  assert.equal(state.sessionActivity(session), 'idle', 'back on screen: seen again');
});

test('a session open on a phone counts as seen, and opening it there clears its marks', () => {
  const { state, add, listeners, rows } = harness();
  const session = add('remote');
  listeners.busy('remote', true);
  listeners.notice('remote', 'Permission requested', 'attention');
  state.markUnread('remote');
  listeners.remoteViewing(['remote']);
  assert.equal(state.attentionSessions.has('remote'), false);
  assert.equal(state.responseReadySessions.has('remote'), false);
  for (const row of rows.get('remote')) assert.equal(row.classList.contains('needs-attention'), false);
  listeners.busy('remote', false);
  listeners.notice('remote', 'Permission requested', 'attention');
  listeners.notice('remote', 'Finished', 'idle');
  assert.equal(state.sessionActivity(session), 'idle');
  listeners.remoteViewing([]);
  listeners.notice('remote', 'Finished', 'idle');
  assert.equal(state.sessionActivity(session), 'ready', 'closed on the phone: no longer seen');
});

test('a phone can mark a session read or unread', () => {
  const { state, add, listeners } = harness();
  const session = add('s1');
  listeners.remoteMarkRead('s1', false);
  assert.equal(state.sessionActivity(session), 'ready');
  listeners.remoteMarkRead('s1', true);
  assert.equal(state.sessionActivity(session), 'idle');
});

test('a session waiting for its subagent shows the grey spinner, and working again shows the blue one', () => {
  const { state, add, rows, listeners } = harness();
  const session = add('waiting');
  listeners.subagent('waiting', true);
  assert.equal(state.sessionActivity(session), 'subagent');
  for (const row of rows.get('waiting')) assert.equal(row.classList.contains('subagent-busy'), true);
  listeners.busy('waiting', true);
  assert.equal(state.sessionActivity(session), 'running', 'the main agent at work comes first');
  listeners.busy('waiting', false);
  assert.equal(state.sessionActivity(session), 'subagent');
  listeners.subagent('waiting', false);
  for (const row of rows.get('waiting')) assert.equal(row.classList.contains('subagent-busy'), false);
  assert.notEqual(state.sessionActivity(session), 'subagent');
});

test('needs-you comes before a working subagent, and a subagent before an unread answer', () => {
  const { state, add, listeners } = harness();
  const asking = add('asking');
  listeners.subagent('asking', true);
  state.attentionSessions.add('asking');
  assert.equal(state.sessionActivity(asking), 'attention');
  const done = add('done');
  state.responseReadySessions.add('done');
  listeners.subagent('done', true);
  assert.equal(state.sessionActivity(done), 'subagent');
  assert.equal(state.groupState([done, add('quiet')]), 'subagent');
});
