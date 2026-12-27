// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-window-own.test.js and session-window-own-layout.test.js share.

const { plain, APP, warningConsole, memoryStorage, element, createElement, reactGlobals } = require('./session-window-rig');
const { legacyScript } = require('../../testing/renderer-classic');
const vm = require('node:vm');

const leaf = (id) => ({ session: id });
const split = (kind, a, b) => ({ split: kind, ratio: 0.5, a, b });

// ---- The session window ----

/** session-window.js in a window opened for `own`, with stubs for app.js and the page. */
function sessionWindow({ own = 'S1', live = [own], sessions = [own], states = [], storage = memoryStorage(), tabStorage = memoryStorage(), setup } = {}) {
  const log = [];
  const listeners = {};
  const timers = [];
  const { warnings, console } = warningConsole();
  let ready = null;
  const on = (name) => (fn) => {
    listeners[name] = fn;
  };
  const api = {
    sessionWindowRun: async (name, args) => {
      log.push(['relay', name, plain(args)]);
      return name !== 'refused';
    },
    getSessionStates: async () => states,
    setSessionWindowViewing: () => {},
    onMoveSessionToWindow: on('moved'),
    onRelayedStartFailed: on('startFailed'),
    onSessionOwnerChanged: on('owner'),
    onProcessExited: on('exited'),
    onTerminalReplayed: on('replayed'),
  };
  const context = vm.createContext({
    console,
    Map,
    Set,
    JSON,
    Promise,
    URLSearchParams,
    Object,
    Array,
    Date,
    ...reactGlobals,
    location: { search: `?sessionWindow=${own}` },
    document: {
      body: element('body'),
      createElement,
      hidden: false,
      getElementById: () => null,
      addEventListener: (type, fn) => {
        if (type === 'DOMContentLoaded') ready = fn;
      },
    },
    localStorage: storage,
    sessionStorage: tabStorage,
    setTimeout: (fn, ms = 0) => timers.push({ fn, ms }),
    clearTimeout: () => {},
    activePtyIds: new Set(live),
    activeSessionId: null,
    openSessions: new Map(),
    sessionMap: new Map(sessions.map((id) => [id, { sessionId: id, projectPath: APP, runtime: 'claude' }])),
    tileState: { scope: 'main' },
    persistedTerminalSessions: () => [],
    openSession: async (session) => {
      log.push(['open', session.sessionId]);
      context.openSessions.set(session.sessionId, { session, closed: false });
      // openSession ends with showSession, as app.js's does.
      context.window.showSession(session.sessionId);
    },
    showSession: (id) => log.push(['show', id]),
    launchNewSession: async () => {
      throw new Error('a session window never starts a session itself');
    },
    openRawTerminalSession: async (session, opts) => {
      log.push(['reattach', session.sessionId, plain(opts)]);
      return { ok: true, reattached: true };
    },
    navigateSession: () => log.push(['navigate']),
    removeFromSplit: (id) => log.push(['unsplit', id]),
    destroySession: (id, opts) => {
      log.push(['destroy', id, plain(opts)]);
      context.openSessions.delete(id);
    },
    placeTileSplit: (...args) => log.push(['place', ...plain(args)]),
    // The module imports tileStore and tileCurrentId (R23) where the script checked typeof: an empty store and no re-keys.
    tileStore: () => ({ all: () => [], drop() {}, set() {} }),
    tileCurrentId: (id) => id,
    close: () => log.push(['close window']),
  });
  context.window = context;
  context.api = api;
  setup?.(context);
  vm.runInContext(legacyScript('session-window.js'), context);
  ready();
  // What waits for the other listeners of an event (app.js's) to run first.
  const later = () =>
    timers
      .splice(0)
      .filter((timer) => !timer.ms)
      .forEach((timer) => timer.fn());
  return { context, log, listeners, later, timers, warnings };
}

module.exports = { leaf, split, sessionWindow };
