// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/opencode-sessions.ts that test/opencode-sessions.test.js leaves out: a service that fails with an
// error of its own while the sessions of a family are read (state, stop, and the automations a stop reports), and the
// same when what it answers cannot be read.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpencodeSessions, NOT_CHECKED, SESSION_ID } = require(srcPaths.file('opencode-sessions'));

const DIRECTORY = '/Users/demo/app';
const MAIN = 'ses_main';

/** A service whose routes answer from `routes` (path → { status, body } or a function), and fail with an Error for a route that is an Error. */
function fakeService(routes) {
  return {
    async request(method, path) {
      const route = routes[path.split('?')[0]] ?? { status: 404, body: null };
      const answer = typeof route === 'function' ? route() : route;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

const timers = {
  now: () => 0,
  setTimeout: (fn) => {
    fn();
    return {};
  },
  clearTimeout() {},
};
const ok = (data) => ({ status: 200, body: { data } });
const none = ok({});

test('an error of the service itself is not a state: it reaches the caller of state()', async () => {
  const service = fakeService({
    '/api/session/active': ok({ ses_other: {} }),
    '/api/permission/request': ok([]),
    '/api/form': ok([]),
    '/api/session/ses_other': new Error('the service fell over'),
  });
  await assert.rejects(createOpencodeSessions({ service, timers }).state(MAIN, DIRECTORY), /the service fell over/);
});

test('an error of the service itself while a stop looks for what runs reaches the caller of stop()', async () => {
  const service = fakeService({ '/api/session/active': ok({ ses_other: {} }), '/api/session/ses_other': new Error('the service fell over') });
  await assert.rejects(createOpencodeSessions({ service, timers }).stop(MAIN, DIRECTORY), /the service fell over/);
});

test('the automations of a stop: not checked when a session of one cannot be read, and an error of the service reaches the caller', async () => {
  const automations = ok([{ status: 'active', sessionID: 'ses_child' }, { status: 'stopped', sessionID: 'ses_old' }, null]);
  const unreadable = fakeService({
    '/api/session/active': none,
    '/api/experimental/automation': automations,
    '/api/session/ses_child': { status: 500, body: null },
  });
  assert.deepEqual(await createOpencodeSessions({ service: unreadable, timers }).stop(MAIN, DIRECTORY), { stopped: true, automations: NOT_CHECKED });
  const failing = fakeService({
    '/api/session/active': none,
    '/api/experimental/automation': automations,
    '/api/session/ses_child': new Error('the service fell over'),
  });
  await assert.rejects(createOpencodeSessions({ service: failing, timers }).stop(MAIN, DIRECTORY), /the service fell over/);
});

test('the automations of a stop that was aborted, of a folder that is not named, or that the service does not list, are not checked', async () => {
  const service = fakeService({ '/api/session/active': none, '/api/experimental/automation': { status: 200, body: { data: 'none' } } });
  assert.deepEqual(await createOpencodeSessions({ service, timers }).stop(MAIN, DIRECTORY), { stopped: true, automations: NOT_CHECKED });
  assert.deepEqual(await createOpencodeSessions({ service, timers }).stop(MAIN, ''), { stopped: true, automations: NOT_CHECKED });
});

test('a session id is ses_ and letters or digits, at most 64', () => {
  assert.equal(SESSION_ID.test('ses_a1B2'), true);
  assert.equal(SESSION_ID.test('ses_'), false);
  assert.equal(SESSION_ID.test(`ses_${'a'.repeat(65)}`), false);
});
