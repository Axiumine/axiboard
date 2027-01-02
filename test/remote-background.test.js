// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a phone is told of a session's background tasks: how many and since when, never their names (src/main/remote-background.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('remote-api.js'));
const { install } = require(srcPaths.file('ipc-registry'));
const { backgroundForPhones } = require(srcPaths.file('remote-background'));
require(srcPaths.file('remote-session-extras'));

const states = () => createRemoteApi({ getHandler: () => null }).call('get-session-states', [], null);

test('the states a phone reads leave out the names of the background tasks', async () => {
  assert.deepEqual(await states(), { result: [] }, 'no window has registered its list yet');
  const ipcMain = { handle: () => {}, on: () => {} };
  install(ipcMain);
  const awaiting = { since: 1, until: 2, for: [] };
  const plain = { sessionId: 's1', busy: true };
  ipcMain.handle('get-session-states', () => [plain, { sessionId: 's2', awaiting, background: { count: 1, since: 5, titles: ['deploy --key sk-secret'] } }]);
  assert.deepEqual(await states(), { result: [plain, { sessionId: 's2', awaiting, background: { count: 1, since: 5 } }] });
});

test('a background that is none stays none', () => {
  assert.equal(backgroundForPhones(null), null);
  assert.equal(backgroundForPhones('x'), null);
});
