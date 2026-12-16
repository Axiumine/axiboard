// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre's handlers (notification-center.ts), and what a phone may
// ask of them (remote-notifications.ts): a wrong box or id reaches nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { registerNotifications } = require(paths.file('notification-center'));
const { createRemoteApi } = require(paths.file('remote-api'));
require(paths.file('remote-notifications'));

function setup() {
  const calls = [];
  const handlers = {};
  const centre = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); return { did: name }; } });
  registerNotifications({ handle: (channel, fn) => { handlers[channel] = fn; } }, () => centre);
  const ask = (channel, ...args) => handlers[channel](null, ...args);
  const remote = createRemoteApi({ getHandler: channel => (handlers[channel] ? { fn: handlers[channel] } : null) });
  return { calls, ask, remote, handlers };
}

test('each channel reaches the centre with its arguments', () => {
  const { ask, calls } = setup();
  assert.deepEqual(ask('get-notifications', 'unread'), { did: 'page' });
  ask('get-notifications', 'read', { lastAt: 5, id: 2 });
  ask('move-notifications', [1, 2], 'read');
  ask('move-all-notifications', 'read', 'archived', 900);
  ask('delete-notifications', [3]);
  ask('delete-all-notifications', 'archived', 900);
  ask('open-notification', 4);
  assert.deepEqual(calls, [
    ['page', 'unread', null], ['page', 'read', { lastAt: 5, id: 2 }], ['move', [1, 2], 'read'], ['moveAll', 'read', 'archived', 900],
    ['remove', [3]], ['removeAll', 'archived', 900], ['open', 4],
  ]);
});

test('a wrong box is refused, and what is no id or no place is left out', () => {
  const { ask, calls } = setup();
  for (const answer of [
    ask('get-notifications', 'trash'), ask('move-notifications', [1], 'deleted'), ask('move-all-notifications', 'x', 'read', 1),
    ask('move-all-notifications', 'read', 'x', 1), ask('delete-all-notifications', null, 1),
  ]) assert.ok(answer.error);
  assert.deepEqual(calls, []);
  ask('move-notifications', [1, '2', null, 1.5], 'read');
  ask('delete-notifications', 'all');
  ask('get-notifications', 'read', { lastAt: 'x', id: 1 });
  assert.deepEqual(calls, [['move', [1], 'read'], ['remove', []], ['page', 'read', null]]);
});

test('a phone asks through the same handlers, each parameter checked', async () => {
  const { remote, calls } = setup();
  assert.deepEqual(await remote.call('get-notifications', ['unread']), { result: { did: 'page' } });
  await remote.call('get-notifications', ['unread', { lastAt: 5, id: 2 }]);
  await remote.call('move-notifications', [[1], 'read']);
  await remote.call('move-all-notifications', ['unread', 'read', 10]);
  await remote.call('delete-notifications', [[1]]);
  await remote.call('delete-all-notifications', ['read', 10]);
  assert.equal(calls.length, 6);
  for (const [method, params] of [
    ['get-notifications', ['trash']], ['get-notifications', ['read', { lastAt: 5 }]], ['get-notifications', ['read', 'x']],
    ['move-notifications', [['1'], 'read']], ['move-notifications', [Array.from({ length: 501 }, () => 1), 'read']], ['move-notifications', [[1], 'x']],
    ['move-all-notifications', ['read', 'read', -1]], ['delete-all-notifications', ['read', 'now']],
  ]) assert.match((await remote.call(method, params)).error, /^Wrong parameter/, `${method} ${JSON.stringify(params).slice(0, 60)}`);
  assert.match((await remote.call('open-notification', [1])).error, /Not available/, 'it opens a session on the computer');
  assert.equal(calls.length, 6);
  assert.equal(remote.forwardsEvent('notifications-changed'), true);
});
