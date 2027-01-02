// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A paired device asks whether a CLI shows a menu in place of its prompt before it sends a message there
// (remote-look-at-prompt.ts): the answer is a yes or a no, and a no when nobody can say.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('remote-api'));
const { offerLookAtPrompt } = require(paths.file('src/main/remote-look-at-prompt'));

/** What a device is told of a session whose terminal answers `there`. */
async function asked(session, there) {
  const requests = [];
  offerLookAtPrompt({ sessionOf: (id) => (id === 's1' ? session : undefined), inTerminal: async (request) => (requests.push(request), there) });
  const api = createRemoteApi({ getHandler: () => null });
  const { result, error } = await api.call('look-at-prompt', ['s1'], { device: { id: 'phone', name: 'Phone' } });
  assert.equal(error, undefined);
  return { result, requests };
}

test('a menu in place of the prompt is told, read as the CLI of the session draws it', async () => {
  const { result, requests } = await asked({ runtime: 'codex' }, { ok: false, error: 'none' });
  assert.deepEqual(result, { isHidden: true });
  assert.deepEqual(requests, [{ how: 'look', sessionId: 's1', cli: 'codex', text: '', readText: '', readConfident: false }]);
});

test('a prompt that is there, empty or with a draft, holds nothing back, nor does a terminal that nobody can read', async () => {
  for (const there of [{ ok: true }, { ok: false, error: 'draft' }, { ok: false, error: 'unread' }, { ok: false, error: 'The main window is not open.' }]) {
    const { result, requests } = await asked({ runtime: null }, there);
    assert.deepEqual([result, requests[0].cli], [{ isHidden: false }, 'claude'], JSON.stringify(there));
  }
});

test('a session that is over, unknown, or a plain terminal is not looked at', async () => {
  for (const session of [undefined, { exited: true }, { isPlainTerminal: true }]) {
    const { result, requests } = await asked(session, { ok: false, error: 'none' });
    assert.deepEqual([result, requests], [{ isHidden: false }, []]);
  }
});
