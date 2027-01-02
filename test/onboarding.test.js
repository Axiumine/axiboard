// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who is shown the first steps, and until when (src/main/onboarding.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { appPageEvent } = require('../testing/app-page-event');
const { firstStepsOf, registerOnboarding } = require(paths.file('src/main/onboarding'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));

const PAGE = appPageEvent();
const guardedEvent = (fn) => fn;

/** The calls of the page, over a store of the test. */
function setUp(kept, env = {}) {
  const store = new Map(kept === undefined ? [] : [['onboarding', kept]]);
  const handlers = {};
  registerOnboarding({ handle: (channel, fn) => (handlers[channel] = fn) }, { guardedEvent }, { getSetting: (key) => store.get(key) ?? null, setSetting: (key, value) => store.set(key, value), env });
  return { store, first: (event = PAGE) => handlers['get-first-steps'](event), end: (event = PAGE) => handlers['end-first-steps'](event) };
}

test('a new install sees every step until they are closed, and never again', () => {
  const app = setUp('new');
  assert.equal(app.first(), 'all');
  assert.equal(app.first(), 'all', 'a start that ended before they were closed changes nothing');
  app.end();
  assert.equal(app.first(), null);
});

test('an install from before sees the voice alone, once', () => {
  const app = setUp();
  assert.equal(app.first(), 'voice');
  app.end();
  assert.equal(app.first(), null);
});

test('nobody sees them when they are turned off, and they stay to be seen', () => {
  const app = setUp('new', { AXIBOARD_ONBOARDING: 'off' });
  assert.equal(app.first(), null);
  assert.equal(app.store.get('onboarding'), 'new');
});

test("only the app's own page asks and ends them", () => {
  const app = setUp('new');
  for (const event of [null, appPageEvent({ url: 'https://example.com/' }), appPageEvent({ type: 'webview' })]) {
    assert.equal(app.first(event), null);
    app.end(event);
  }
  assert.equal(app.first(), 'all');
});

test('without an environment of its own it reads the one of the process', (t) => {
  const before = process.env.AXIBOARD_ONBOARDING;
  t.after(() => {
    if (before === undefined) delete process.env.AXIBOARD_ONBOARDING;
    else process.env.AXIBOARD_ONBOARDING = before;
  });
  const handlers = {};
  registerOnboarding({ handle: (channel, fn) => (handlers[channel] = fn) }, { guardedEvent }, { getSetting: () => 'new', setSetting: () => {} });
  process.env.AXIBOARD_ONBOARDING = 'off';
  assert.equal(handlers['get-first-steps'](PAGE), null);
  process.env.AXIBOARD_ONBOARDING = '';
  assert.equal(handlers['get-first-steps'](PAGE), 'all');
});

test("Axiboard Server's interface, which is no page, asks and ends them behind the handlers", () => {
  const store = new Map([['onboarding', 'new']]);
  const steps = firstStepsOf({ getSetting: (key) => store.get(key) ?? null, setSetting: (key, value) => store.set(key, value), env: {} });
  assert.equal(steps.show(), 'all');
  steps.end();
  assert.equal(store.get('onboarding'), 'done');
  assert.equal(steps.show(), null);
});

test('a paired device reads them and closes them for the computer too, and asks of the star by the same handler', async () => {
  const app = setUp('new');
  const api = createRemoteApi({ getHandler: (channel) => (channel === 'get-github-star' ? { fn: () => 'starred' } : null) });
  const call = async (method) => (await api.call(method, [], { device: { id: 'phone' } })).result;
  assert.equal(await call('get-first-steps'), 'all');
  assert.deepEqual(await call('end-first-steps'), { ok: true });
  assert.deepEqual([await call('get-first-steps'), app.first()], [null, null]);
  assert.equal(await call('get-github-star'), 'starred');
});
