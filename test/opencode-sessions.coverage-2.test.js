// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard asks OpenCode's service about a session where the other tests do not go: the model and effort of a
// session checked against a list that has no effort, no default, or not its model; a state read after its time
// limit; and a stop with or without a signal that has something to interrupt.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpencodeSessions, NOT_CHECKED } = require(srcPaths.file('opencode-sessions'));

const DIRECTORY = '/work/app';
const MAIN = 'ses_main';
const ok = (data) => ({ status: 200, body: { data } });

/** A service whose routes answer from `routes` (path → answer or a function of the request); the rest is 404. */
function fakeService(routes) {
  const requests = [];
  return {
    requests,
    async request(method, path) {
      requests.push(`${method} ${path}`);
      const route = routes[`${method} ${path.split('?')[0]}`] ?? routes[path.split('?')[0]] ?? { status: 404, body: null };
      return typeof route === 'function' ? route() : route;
    },
  };
}

/** Timers that run a wait on the next tick and keep the clock still. */
const quick = {
  now: () => 0,
  setTimeout: (fn) => {
    queueMicrotask(fn);
    return 1;
  },
  clearTimeout() {},
};

// --- the model and the effort ---

test('a model with no efforts is listed with none, and an effort that is not a name is refused', async () => {
  const service = fakeService({ '/api/model': ok([{ providerID: 'p', id: 'm' }]) });
  const sessions = createOpencodeSessions({ service, timers: quick });
  assert.deepEqual(await sessions.models(DIRECTORY), [{ id: 'p/m', variants: [] }]);
  assert.deepEqual(await sessions.choose({ id: 'ses_a', directory: DIRECTORY, isNew: true, model: 'p/m' }), { ok: true, model: 'p/m', variant: undefined });
  assert.deepEqual(await sessions.choose({ id: 'ses_a', directory: DIRECTORY, isNew: true, model: 'p/m', variant: 5 }), { ok: false, error: 'not an effort name', refusal: 'The effort must be a name.' });
});

test('an effort alone has no model to be checked against when the folder has no default', async () => {
  const service = fakeService({ '/api/model': ok([{ providerID: 'p', id: 'm', variants: [{ id: 'high' }] }]) });
  const result = await createOpencodeSessions({ service, timers: quick }).choose({ id: 'ses_a', directory: DIRECTORY, isNew: true, variant: 'high' });
  assert.deepEqual(result, { ok: false, error: 'there is no model to set the effort of' });
});

test('an effort alone is for the default model of the folder when the session id cannot be looked up', async () => {
  const service = fakeService({
    '/api/model': ok([{ providerID: 'p', id: 'm', variants: [{ id: 'high' }, null] }]),
    '/api/model/default': ok({ providerID: 'p', id: 'm' }),
  });
  const result = await createOpencodeSessions({ service, timers: quick }).choose({ id: 'not-an-id', directory: DIRECTORY, isNew: false, variant: 'high' });
  assert.deepEqual(result, { ok: true, model: 'p/m', variant: 'high' });
  assert.equal(
    service.requests.some((request) => request.includes('not-an-id')),
    false,
    'no request names an id that is not one',
  );
});

test('a model that the list does not have is refused when the wait is cut short, with the names that exist', async () => {
  const service = fakeService({ '/api/model': ok([{ providerID: 'p', id: 'm' }]) });
  const result = await createOpencodeSessions({ service, timers: quick }).choose({ id: 'ses_a', directory: DIRECTORY, isNew: true, model: 'p/missing', signal: AbortSignal.abort() });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'the model is not in the list');
  assert.match(result.refusal, /OpenCode has no model named "p\/missing" for this folder\. Available: p\/m\./);
});

test("the model of a session that the list does not have is said to be the session's own", async () => {
  const service = fakeService({
    '/api/model': ok([{ providerID: 'p', id: 'm', variants: [{ id: 'high' }] }]),
    '/api/session/ses_a': ok({ id: 'ses_a', model: { providerID: 'p', id: 'gone' } }),
  });
  const result = await createOpencodeSessions({ service, timers: quick }).choose({ id: 'ses_a', directory: DIRECTORY, isNew: false, variant: 'high' });
  assert.deepEqual(result, { ok: false, error: 'its model is not in the list' });
});

test('an effort that is not a name is not set on a session', async () => {
  const service = fakeService({});
  const result = await createOpencodeSessions({ service, timers: quick }).setModel('ses_a', DIRECTORY, { model: 'p/m', variant: 5 });
  assert.deepEqual(result, { ok: false, error: 'The effort must be a name.' });
  assert.deepEqual(service.requests, []);
});

// --- state after its time limit ---

/** A clock that is on time for the first look at it, and 20 s on for every look after. */
function lateClock() {
  let looks = 0;
  return { now: () => (looks++ === 0 ? 0 : 20_000), setTimeout: quick.setTimeout, clearTimeout() {} };
}

test('a state that is read after its time limit is unknown, whether it was walking a session or had nothing left to walk', async () => {
  const routes = (active) => ({ '/api/session/active': ok(active), '/api/permission/request': ok([]), '/api/form': ok([]) });
  const walking = fakeService(routes({ ses_other: {} }));
  assert.equal(await createOpencodeSessions({ service: walking, timers: lateClock() }).state(MAIN, DIRECTORY), 'unknown');
  assert.equal(
    walking.requests.some((request) => request.includes('/api/session/ses_other')),
    false,
    'a session is not asked for after the limit',
  );

  const quiet = fakeService(routes({}));
  assert.equal(await createOpencodeSessions({ service: quiet, timers: lateClock() }).state(MAIN, DIRECTORY), 'unknown');
  assert.equal(await createOpencodeSessions({ service: fakeService(routes({})), timers: quick }).state(MAIN, DIRECTORY), 'idle');
});

// --- stop ---

test('a stop of something that is not a session id asks nothing', async () => {
  const service = fakeService({});
  assert.deepEqual(await createOpencodeSessions({ service, timers: quick }).stop('nope', DIRECTORY), { stopped: false, automations: NOT_CHECKED });
  assert.deepEqual(service.requests, []);
});

test('a session with a subagent that runs is interrupted, waited for and looked at again, with a signal or without one', async () => {
  for (const signal of [undefined, new AbortController().signal]) {
    let interrupted = false;
    const service = fakeService({
      '/api/session/active': () => ok(interrupted ? {} : { ses_child: {} }),
      '/api/session/ses_child': ok({ id: 'ses_child', parentID: MAIN }),
      '/api/session/ses_main': ok({ id: MAIN, parentID: null }),
      'POST /api/session/ses_child/interrupt': () => {
        interrupted = true;
        return { status: 200, body: null };
      },
      '/api/experimental/automation': ok([{ status: 'active', sessionID: 'ses_child' }]),
    });
    const result = await createOpencodeSessions({ service, timers: quick }).stop(MAIN, DIRECTORY, { signal });
    assert.deepEqual(result, { stopped: true, automations: 1 }, signal ? 'with a signal' : 'without one');
    assert.deepEqual(
      service.requests.filter((request) => request.startsWith('POST')),
      ['POST /api/session/ses_child/interrupt'],
    );
  }
});
