// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live sessions and the timers the tests of session-control-live.ts run against (test/session-control-live*.test.js).
const srcPaths = require('../../testing/paths');

const { createLiveSessions } = require(srcPaths.file('session-control-live'));

function setup({ agentState } = {}) {
  const sessions = new Map();
  const timers = new Map();
  let nextTimer = 1;
  let lookups = 0;
  const live = createLiveSessions({
    liveState: (id) => {
      lookups += 1;
      return sessions.get(id) || null;
    },
    ...(agentState && { agentState }),
    setTimer: (fn, ms) => {
      timers.set(nextTimer, { fn, ms });
      return nextTimer++;
    },
    clearTimer: (timer) => {
      timers.delete(timer);
    },
  });
  return {
    live,
    sessions,
    timers,
    /** Fire only the timers of `ms`. */
    fireTimersOf(ms) {
      for (const [timer, { fn, ms: due }] of [...timers])
        if (due === ms) {
          timers.delete(timer);
          fn();
        }
    },
    lookups: () => lookups,
    open(id, state = {}) {
      sessions.set(id, { sessionId: id, busy: false, subagents: false, attention: false, exited: false, starting: false, ...state });
    },
    /** As the app does: the session is under its new id before the event is sent. */
    move(from, to, channel = 'session-forked') {
      const state = sessions.get(from);
      sessions.delete(from);
      if (state) sessions.set(to, { ...state, sessionId: to, starting: false });
      live.onEvent(channel, [from, to]);
    },
    busy(id, busy) {
      sessions.get(id).busy = busy;
      live.onEvent('cli-busy-state', [id, busy]);
    },
    /** As the app does: the session is marked, the event is sent, then it is gone. */
    exit(id, alsoUnder = []) {
      sessions.get(id).exited = true;
      for (const sent of [id, ...alsoUnder]) live.onEvent('process-exited', [sent, 0, null, false]);
      sessions.delete(id);
    },
    fireTimers() {
      for (const [timer, { fn }] of [...timers]) {
        timers.delete(timer);
        fn();
      }
    },
  };
}

/** Has the promise settled by now? */
async function settled(promise) {
  const pending = Symbol('pending');
  return (await Promise.race([promise, new Promise((resolve) => setImmediate(resolve, pending))])) !== pending;
}

const idle = { until: 'idle', seconds: 60 };

module.exports = { setup, settled, idle };
