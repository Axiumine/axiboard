// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// get-session-owners (session-windows.ts): the sessions session windows own.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { registerSessionOwners, RETURNING } = require(paths.file('src/main/session-windows.ts'));

test('the sessions in a session window, by their real id when they have one', () => {
  const handlers = new Map();
  const activeSessions = new Map([
    ['main', { owner: null }],
    ['win', { owner: 7 }],
    ['old', { owner: 8, realSessionId: 'new' }],
    ['back', { owner: RETURNING }],
  ]);
  registerSessionOwners(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    {
      activeSessions,
      sessionWindows: { ownerOf: (session) => (typeof session.owner === 'number' ? {} : session.owner) },
    },
  );
  assert.deepEqual(handlers.get('get-session-owners')({}), ['win', 'new']);
});
