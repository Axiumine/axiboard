// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's own tools for sessions, waits, delivery, states and alerts (app/session-control-wiring.ts, agents/wait-until.ts,
// session-alerts.ts) over live sessions a test makes, with the clock in its hands: what test/session-awaiting*.test.js run
// against.
const paths = require('../../testing/paths');
const { noAgents } = require('../../testing/no-agents');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { SessionControlWiring } = require(paths.file('app/session-control-wiring'));
const { createSessionControl } = require(paths.file('session-control'));
const { createSquadDelivery, wakeLine } = require(paths.file('squad-delivery'));
const { createSessionAlerts } = require(paths.file('session-alerts'));
const { sessionStates } = require(paths.file('session-states'));
const { createAgentTables } = require(paths.file('src/main/agents/schema.ts'));
const { Waits, TICK_MS } = require(paths.file('src/main/agents/wait-until.ts'));
const { runningSession, stateOf } = require(paths.file('src/main/agents/unattended-sessions.ts'));

/** 14:00 of a day, by the computer's calendar. */
const START = new Date(2027, 0, 4, 14).getTime();
/** From the Enter of a line to the first sign of work, as measured with Claude Code. */
const STARTS_AFTER_MS = 60;
const nothing = () => {};

/** Lets what waits on a promise run; setImmediate is not one of the mocked timers. */
const settle = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** The sessions of the squad: what a CLI shows when its turn begins, and what is typed into it. */
function sessionsOf(emit) {
  const sessions = new Map();
  const typed = [];
  const loses = new Map();
  const busy = (id, isBusy) => {
    sessions.get(id)._cliBusy = isBusy;
    emit('cli-busy-state', id, isBusy);
  };
  const write = (id, data) => {
    typed.push([id, data]);
    if (data !== '\r' || !loses.has(id)) return;
    const left = loses.get(id);
    loses.set(id, left - 1);
    if (left <= 0) setTimeout(() => busy(id, true), STARTS_AFTER_MS);
  };
  return {
    sessions,
    typed,
    busy,
    /** A session that runs, at work unless it says otherwise. */
    open(id, more = {}) {
      const session = { runtime: 'claude', projectPath: '/repo', exited: false, _cliBusy: true, pty: { write: (data) => write(id, data) }, ...more };
      sessions.set(id, session);
      return session;
    },
    /** What is typed into it starts a turn, after as many lines that are lost. */
    answers: (id, lost = 0) => loses.set(id, lost),
  };
}

/** wait_until as app/unattended-wiring.ts makes it: looked at every half a minute, its end typed into the session. */
function waitsOf({ db, sessions, emit, wiring, log, woken }) {
  let ids = 0;
  const probes = { sessionState: (id, waiterId) => stateOf(runningSession(sessions, id), runningSession(sessions, waiterId)), checks: async () => 'pending', stampOf: () => '' };
  const wake = ({ sessionId }, news) => {
    woken.push([sessionId, news]);
    wiring.delivery.enqueue(sessionId, wakeLine(1, 'axiboard'));
  };
  const waits = new Waits({ db, probes, wake, changed: () => emit('unattended-changed'), now: () => Date.now(), newId: () => `w${++ids}`, log });
  wiring.awaitings.serveRows(() => waits.list());
  return waits;
}

function database() {
  const db = memoryDatabase();
  createAgentTables(db);
  return db;
}

/** `settings` and `db`: what is on the disk already, as after a restart, at `now`. */
function world(t, { settings = new Map(), db = database(), now = START } = {}) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
  const sinks = [];
  const heard = [];
  const errors = [];
  const names = new Map();
  const said = [];
  const addSink = (sink) => sinks.push(sink);
  const emit = (channel, ...args) => {
    heard.push([channel, ...args]);
    for (const sink of sinks) sink(channel, args);
  };
  const made = sessionsOf(emit);
  const { sessions } = made;
  const log = { info: nothing, warn: nothing, error: (...args) => errors.push(args) };
  const alerts = createSessionAlerts({ emit: nothing, titleOf: (id) => id, isLooking: () => false, onPhone: () => false, show: (alert) => said.push([alert.sessionId, alert.kind, Date.now()]), close: nothing });
  addSink(alerts.eventSink);
  const wiring = new SessionControlWiring({
    make: { createSessionControl, createSquadDelivery, createSquadStore: () => ({ claims: () => [], statusOf: () => null }), createControlTokens: () => ({}), createMcpHttpServer: () => ({}), createRpcHandler: () => nothing, createOpencodeTools: () => ({ state: () => null, rekey: nothing }) },
    db: {
      DATA_DIR: '/data',
      database: db,
      getMeta: (id) => ({ squadId: 'squad', squadName: id, name: names.get(id) ?? null }),
      getCachedSessionInfo: () => null,
      squadMembers: () => [...sessions.keys()].map((sessionId) => ({ sessionId, squadName: sessionId })),
      listProjects: () => [],
      listProjectFolders: () => [],
    },
    log,
    app: { getVersion: () => '1.0.0' },
    getSetting: (key) => settings.get(key) ?? null,
    setSetting: (key, value) => settings.set(key, structuredClone(value)),
    settingsFor: () => ({ agentSessions: true }),
    isCliEnabled: () => true,
    notices: () => ({ ready: [] }),
    ipcMain: { handle: nothing },
    projects: { planTools: () => ({}) },
    ...noAgents(),
    launcher: {},
    emit,
    addSink,
    activeSessions: sessions,
    sessionStates,
  });
  const woken = [];
  const waits = waitsOf({ db, sessions, emit, wiring, log, woken });
  const ticking = setInterval(() => void waits.tick(), TICK_MS);

  /** Time goes by, a step at a time, as what one timer starts may start another. */
  async function pass(ms, step = 500, each = nothing) {
    for (let left = ms; left > 0; left -= step) {
      t.mock.timers.tick(Math.min(step, left));
      await settle();
      each();
    }
  }

  const stateNow = (id) => wiring.control.shared.live.stateOf(id);
  return {
    ...made,
    wiring,
    waits,
    settings,
    db,
    emit,
    heard,
    errors,
    said,
    /** What each wait_until that ended told its session. */
    woken,
    pass,
    stateNow,
    /** The computer sleeps, where the clock goes on and the timers do not: they are of the mocked time, which stays. */
    sleep(ms) {
      const { now: awake } = Date;
      t.mock.method(Date, 'now', () => awake.call(Date) + ms);
    },
    /** The looks of the waits stop, as when one of them never answers. */
    hang: () => clearInterval(ticking),
    title: (id, name) => names.set(id, name),
    async busy(id, isBusy) {
      made.busy(id, isBusy);
      await settle();
    },
    /** A call of a tool that goes on: its answer, once there is one. */
    call(id, tool, args, signal) {
      const open = { answer: undefined };
      open.over = wiring.control.call(id, tool, args, { signal }).then((answer) => {
        open.answer = answer;
      });
      return open;
    },
    /** A session as list_sessions has it. */
    async row(id) {
      const { value } = await wiring.control.call(id, 'list_sessions', {});
      return value.find((row) => row.sessionId === id);
    },
    /** What a session is for the tools, each time it changes in `ms`: [since now, state]. */
    async follow(id, ms) {
      const from = Date.now();
      const seen = [[0, stateNow(id)]];
      await pass(ms, 20, () => {
        const state = stateNow(id);
        if (state !== seen.at(-1)[1]) seen.push([Date.now() - from, state]);
      });
      return seen;
    },
  };
}

module.exports = { world, settle, START, TICK_MS };
