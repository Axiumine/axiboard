// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-alert-wiring.test.js and session-alert-wiring-taken-back.test.js share.

const assert = require('node:assert/strict');
const os = require('node:os');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { ActivityStore } = require(paths.file('activity/store'));
const { createAlertCentre, SWEEP_MS } = require(paths.file('app/session-alert-wiring'));
const { NotificationCenter, NotificationStore } = require(paths.file('notification-center'));
const { FINISHED_DELAY_MS, ATTENTION_DELAY_MS, WORDS_DELAY_MS } = require(paths.file('session-alerts'));
const { RETRY_AFTER_MS } = require(paths.file('turn-text'));

/** Lets what waits on a promise run; setImmediate is not one of the mocked timers. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const aWindow = () => {
  const sent = [];
  return {
    sent,
    destroyed: false,
    isDestroyed() {
      return this.destroyed;
    },
    webContents: { send: (...args) => sent.push(args) },
  };
};

function harness(t, { settings = {}, db } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const state = {
    settings: { desktopNotifications: true, notifyAttention: true, notifyFinished: true, notifyAgents: true, agentTextComputer: true, agentTextPhone: true, notifyQuietMinutes: 30, notificationsArchiveDays: 0, notificationsDeleteDays: 0, warnAgentSetup: !!db, ...settings },
    idle: 'active',
    focused: null,
    main: aWindow(),
    own: new Map(),
    list: undefined,
    front: null,
    phone: new Set(),
    live: {},
    rows: {},
    meta: {},
    answers: {},
  };
  const sinks = [];
  const heard = [];
  const did = [];
  const popups = [];
  const listeners = {};
  const handlers = {};
  class Notification {
    static isSupported() {
      return true;
    }
    constructor(options) {
      Object.assign(this, options, {
        on: (name, fn) => {
          this[name] = fn;
        },
        show() {},
        close: () => {
          this.closed = true;
        },
      });
      popups.push(this);
    }
  }
  const emit = (channel, ...args) => {
    heard.push([channel, ...args]);
    for (const sink of sinks) sink(channel, args);
  };
  const store = new NotificationStore(memoryDatabase());
  const database = memoryDatabase();
  assert.equal(new ActivityStore(database).stamps().size, 0);
  const centre = createAlertCentre({
    app: {
      on: (name, fn) => {
        listeners[name] = fn;
      },
      focus: () => did.push('focus the app'),
    },
    Notification,
    powerMonitor: { getSystemIdleState: () => state.idle },
    emit,
    addSink: (sink) => sinks.push(sink),
    log: { warn() {} },
    createCenter: (deps) => new NotificationCenter({ ...deps, store }),
    getHarness: () => ({ id: 'codex', transcriptPath: () => null }),
    ipcMain: {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
      on() {},
    },
    store: { database, DATA_DIR: os.tmpdir(), listProjectFolders: () => [], getSetting: () => null, setSetting() {}, ...db },
    settings: () => state.settings,
    // A transcript with the answer of a session, written when the test sets it.
    transcripts: {
      pendingCalls: async () => state.pending ?? [],
      openQuestion: async () => ({ stamp: '1', question: { callId: 'q1', text: 'Which one?', more: 0, at: 0 } }),
      recent: async (row) => {
        const text = state.answers[row.summary];
        const message = { role: 'assistant', content: [{ type: 'text', text }] };
        return { entries: text ? [{ type: 'assistant', timestamp: new Date().toISOString(), message }] : [], complete: true };
      },
    },
    windows: {
      focused: () => state.focused,
      main: () => state.main,
      ofSession: (id) => state.own.get(id),
      ofNotifications: () => state.list,
      openNotifications: () => did.push('open the list'),
      bringForward: () => did.push('bring its window'),
      showMain: () => did.push('show the main window'),
      createMain: () => did.push('make the main window'),
    },
    sessions: {
      front: () => state.front,
      onPhone: (id) => state.phone.has(id),
      all: () => Object.entries(state.live),
      live: (id) => state.live[id],
      row: (id) => (id in state.rows ? state.rows[id] : { summary: `Session ${id}`, projectPath: '/shop' }),
      meta: (id) => state.meta[id],
    },
    projects: {
      byId: (id) => (id === 'p1' ? { id: 'p1', name: 'Filed', root: db?.root } : null),
      ofFolder: (folder) => (folder === '/shop' ? { id: 'p2', name: 'Shop', root: db?.root } : null),
    },
  });
  // A turn that ends, with every look at its transcript.
  const finish = async (id) => {
    emit('cli-busy-state', id, true);
    emit('cli-busy-state', id, false);
    t.mock.timers.tick(FINISHED_DELAY_MS);
    await settle();
    for (const wait of RETRY_AFTER_MS) {
      t.mock.timers.tick(wait);
      await settle();
    }
  };
  const unread = () => centre.notifications.page('unread').items;
  const ask = (channel, ...args) => handlers[channel]({}, ...args);
  return { ...centre, centre: centre.notifications, state, store, heard, did, popups, listeners, ask, emit, finish, unread, tick: (ms) => t.mock.timers.tick(ms) };
}

module.exports = { SWEEP_MS, ATTENTION_DELAY_MS, WORDS_DELAY_MS, aWindow, harness };
