// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre's handlers (notification-center.ts), and what a phone may
// ask of them (remote-notifications.ts): a wrong box or id reaches nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { registerNotifications } = require(paths.file('notification-center'));
const { createRemoteApi } = require(paths.file('remote-api'));
const { phoneNotifications } = require(paths.file('remote-notifications'));

function setup() {
  const calls = [];
  const handlers = {};
  const centre = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (...args) => {
          calls.push([name, ...args]);
          return { did: name };
        },
    },
  );
  registerNotifications(
    {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    () => centre,
  );
  const ask = (channel, ...args) => handlers[channel](null, ...args);
  const localMethods = phoneNotifications({ center: () => centre, takesSent: (id) => calls.push(['takesSent', id]) });
  const remote = createRemoteApi({ getHandler: (channel) => (handlers[channel] ? { fn: handlers[channel] } : null), localMethods });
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
    ['page', 'unread', null],
    ['page', 'read', { lastAt: 5, id: 2 }],
    ['move', [1, 2], 'read'],
    ['moveAll', 'read', 'archived', 900],
    ['remove', [3]],
    ['removeAll', 'archived', 900],
    ['open', 4],
  ]);
});

test('a wrong box is refused, and what is no id or no place is left out', () => {
  const { ask, calls } = setup();
  for (const answer of [ask('get-notifications', 'trash'), ask('move-notifications', [1], 'deleted'), ask('move-all-notifications', 'x', 'read', 1), ask('move-all-notifications', 'read', 'x', 1), ask('delete-all-notifications', null, 1)]) assert.ok(answer.error);
  assert.deepEqual(calls, []);
  ask('move-notifications', [1, '2', null, 1.5], 'read');
  ask('delete-notifications', 'all');
  ask('get-notifications', 'read', { lastAt: 'x', id: 1 });
  assert.deepEqual(calls, [
    ['move', [1], 'read'],
    ['remove', []],
    ['page', 'read', null],
  ]);
});

test('a phone asks for itself, each parameter checked', async () => {
  const { remote, calls } = setup();
  const client = { device: { id: 'p1' } };
  const call = (method, ...params) => remote.call(method, params, client);
  assert.deepEqual(await call('get-notifications', 'unread'), { result: { did: 'page' } });
  await call('get-notifications', 'unread', { lastAt: 5, id: 2 }, true);
  await call('move-notifications', [1], 'read');
  await call('move-all-notifications', 'unread', 'read', 10);
  await call('delete-notifications', [1]);
  await call('delete-all-notifications', 'read', 10, true);
  const asked = [
    ['page', 'unread', undefined, null],
    ['page', 'unread', { lastAt: 5, id: 2 }, 'p1'],
    ['move', [1], 'read', 'p1'],
    ['moveAll', 'unread', 'read', 10, null],
    ['remove', [1], 'p1'],
    ['removeAll', 'read', 10, 'p1'],
  ];
  assert.deepEqual(calls, [asked[0], ['takesSent', 'p1'], ...asked.slice(1)]);
  for (const [method, params] of [
    ['get-notifications', ['trash']],
    ['get-notifications', ['read', { lastAt: 5 }]],
    ['get-notifications', ['read', 'x']],
    ['move-notifications', [['1'], 'read']],
    ['move-notifications', [Array.from({ length: 501 }, () => 1), 'read']],
    ['move-notifications', [[1], 'x']],
    ['move-all-notifications', ['read', 'read', -1]],
    ['delete-all-notifications', ['read', 'now']],
  ])
    assert.match((await call(method, ...params)).error, /^Wrong parameter/, `${method} ${JSON.stringify(params).slice(0, 60)}`);
  assert.match((await call('open-notification', 1)).error, /Not available/, 'it opens a session on the computer');
  assert.equal(calls.length, 7);
  assert.equal(remote.forwardsEvent('notifications-changed'), true);
  await call('get-notifications', 'unread', null, true);
  assert.deepEqual(calls.slice(7), [['page', 'unread', null, 'p1']], 'said once');
});
