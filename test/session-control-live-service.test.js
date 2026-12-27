// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-control-live.ts: a wait on an OpenCode session asks OpenCode's service what it does.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, settled, idle } = require('./helpers/session-control-live-rig');

// --- OpenCode: what its service says, for the waits (design 5c) ---
//
// An OpenCode session's terminal may miss a subagent's work or question. A wait for "idle" asks the service too
// (agentState: a promise of 'working', 'waiting', 'idle' or 'unknown', or null for a session it does not cover).

/** agentState answered by the test: each question is a promise it settles. */
function askedService() {
  const questions = [];
  const covered = new Set(['oc']);
  const agentState = (id) => {
    if (!covered.has(id)) return null;
    const question = Promise.withResolvers();
    questions.push({ id, ...question });
    return question.promise;
  };
  return { questions, covered, agentState };
}

const RECHECK_MS = 2000;

test('an OpenCode session is done for a wait only once its service agrees: a subagent at work, or an error, holds it', async () => {
  const service = askedService();
  const app = setup(service);
  app.open('oc', { busy: true });
  const wait = app.live.waitFor(['oc'], idle);
  assert.equal(service.questions.length, 0, 'nothing is asked while its terminal says it works');
  app.busy('oc', false);
  assert.equal(service.questions.length, 1);
  assert.equal(await settled(wait), false, 'not before the answer');
  service.questions[0].resolve('working'); // a subagent
  assert.equal(await settled(wait), false);
  assert.deepEqual([...app.timers.values()].map((timer) => timer.ms).sort(), [RECHECK_MS, 60_000]);
  app.fireTimersOf(RECHECK_MS);
  assert.equal(service.questions.length, 2, 'asked again a while later');
  service.questions[1].resolve('unknown'); // the service did not answer: never idle
  assert.equal(await settled(wait), false);
  app.fireTimersOf(RECHECK_MS);
  service.questions[2].reject(new Error('no answer'));
  assert.equal(await settled(wait), false, 'a failed question is unknown');
  app.fireTimersOf(RECHECK_MS);
  service.questions[3].resolve('idle');
  assert.deepEqual(await wait, { done: [{ sessionId: 'oc', state: 'idle' }], pending: [], timedOut: false });
  assert.equal(app.timers.size, 0);
});

test('a question a subagent waits for ends a wait as waiting; no service at all leaves the terminal to say it', async () => {
  const service = askedService();
  const app = setup(service);
  app.open('oc');
  const wait = app.live.waitFor(['oc'], idle);
  service.questions[0].resolve('waiting');
  assert.deepEqual((await wait).done, [{ sessionId: 'oc', state: 'waiting' }]);
  const again = app.live.waitFor(['oc'], idle);
  service.questions[1].resolve(null);
  assert.deepEqual((await again).done, [{ sessionId: 'oc', state: 'idle' }]);
});

test("an answer from before the session's last event is not used", async () => {
  const service = askedService();
  const app = setup(service);
  app.open('oc');
  const wait = app.live.waitFor(['oc'], idle);
  app.busy('oc', true);
  app.busy('oc', false);
  service.questions[0].resolve('idle'); // asked before it worked again
  assert.equal(await settled(wait), false);
  assert.equal(service.questions.length, 2, 'asked again after its new turn');
  service.questions[1].resolve('idle');
  assert.deepEqual((await wait).done, [{ sessionId: 'oc', state: 'idle' }]);
});

test('at the end of the time, a session the service has not confirmed is pending, and nothing more is asked', async () => {
  const service = askedService();
  const app = setup(service);
  app.open('oc');
  app.open('claude');
  const wait = app.live.waitFor(['oc', 'claude'], { until: 'idle', seconds: 5 });
  assert.deepEqual((await wait).done, [{ sessionId: 'claude', state: 'idle' }], 'one the service does not cover is done as before');
  const alone = app.live.waitFor(['oc'], { until: 'idle', seconds: 5 });
  service.questions[1].resolve('working');
  await settled(alone);
  app.fireTimersOf(5000);
  assert.deepEqual(await alone, { done: [], pending: ['oc'], timedOut: true });
  assert.equal(service.questions.length, 2);
  assert.equal(app.timers.size, 0, 'its later question is not left behind');
  // Waiting for the exit asks nothing.
  const exit = app.live.waitFor(['oc'], { until: 'exited', seconds: 5 });
  app.exit('oc');
  assert.deepEqual((await exit).done, [{ sessionId: 'oc', state: 'exited' }]);
  assert.equal(service.questions.length, 2);
});

test('a session the service does not cover is done in the same turn as before', async () => {
  const service = askedService();
  const app = setup(service);
  app.open('claude');
  assert.equal(await settled(app.live.waitFor(['claude'], idle)), true);
  assert.deepEqual(service.questions, []);
});
