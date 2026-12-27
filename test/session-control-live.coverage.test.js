// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The corners of a wait for "idle" that asks OpenCode's service (see session-control-live.test.js for the rest).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createLiveSessions } = require(srcPaths.file('session-control-live'));

const idle = { until: 'idle', seconds: 5 };

/** Live sessions over states the test sets, a service that answers only for 'oc', and timers the test fires. */
function world() {
  const sessions = new Map();
  const timers = new Map();
  const questions = [];
  let nextTimer = 1;
  const live = createLiveSessions({
    liveState: (id) => sessions.get(id) || null,
    agentState: (id) => {
      if (id !== 'oc') return null;
      const question = Promise.withResolvers();
      questions.push(question);
      return question.promise;
    },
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
    questions,
    open: (id, state = {}) => sessions.set(id, { sessionId: id, busy: false, subagents: false, attention: false, exited: false, starting: false, ...state }),
    /** Every timer there is now, also the ones an earlier one takes back as it runs. */
    fireAll() {
      for (const { fn } of [...timers.values()]) fn();
    },
    fireTimersOf(ms) {
      for (const [timer, { fn, ms: due }] of [...timers])
        if (due === ms) {
          timers.delete(timer);
          fn();
        }
    },
  };
}

test("another session's event looks again while the service has not answered: the one asked is still pending", async () => {
  const app = world();
  app.open('oc');
  app.open('other', { busy: true });
  const wait = app.live.waitFor(['oc', 'other'], idle);
  assert.equal(app.questions.length, 1, 'asked once, when its terminal said idle');
  app.sessions.get('other').busy = false;
  app.live.onEvent('cli-busy-state', ['other', false]);
  assert.deepEqual(await wait, { done: [{ sessionId: 'other', state: 'idle' }], pending: ['oc'], timedOut: false });
  assert.equal(app.questions.length, 1, 'not asked again');
});

test('at the end of the time, a session that looks idle for the first time waits for the service, and one it does not cover is done', async () => {
  const app = world();
  app.open('oc', { busy: true });
  app.open('claude', { busy: true });
  const wait = app.live.waitFor(['oc', 'claude'], idle);
  assert.equal(app.questions.length, 0);
  // Their states change with no event: nothing looked until the time was up.
  app.sessions.get('oc').busy = false;
  app.sessions.get('claude').busy = false;
  app.fireTimersOf(5000);
  assert.deepEqual(await wait, { done: [{ sessionId: 'claude', state: 'idle' }], pending: ['oc'], timedOut: false });
  assert.equal(app.questions.length, 1, 'asked once, and not waited for');
  app.questions[0].reject(new Error('too late'));
  await new Promise((resolve) => setImmediate(resolve));
});

test('a timer that was taken back as the wait ended, and runs all the same, changes nothing', async () => {
  const app = world();
  app.open('oc');
  const wait = app.live.waitFor(['oc'], idle);
  app.questions[0].resolve('working');
  await new Promise((resolve) => setImmediate(resolve));
  app.fireAll(); // the end of the time first, then the later question it took back
  assert.deepEqual(await wait, { done: [], pending: ['oc'], timedOut: true });
  assert.equal(app.questions.length, 1, 'no more asked');
});

test("a question of Axiboard's makes an OpenCode session wait for the user, though its service sees a tool at work", async () => {
  const app = world();
  app.open('oc', { busy: true, attention: true, confirming: true });
  assert.deepEqual(await app.live.waitFor(['oc'], idle), { done: [{ sessionId: 'oc', state: 'waiting' }], pending: [], timedOut: false });
  assert.equal(app.questions.length, 0, 'the service is not asked');
});
