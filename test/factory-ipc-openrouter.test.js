// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The OpenRouter side of the Factory tab's handlers (src/main/factory/ipc.ts): the model list and the key.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');

const { registerFactory } = require(paths.file('src/main/factory/ipc'));

const WRONG_ACTION = { error: 'This is not an action of the factory.' };
const KEY = 'sk-or-v1-IPC-SENTINEL-0123456789';

function setup({ withService = true } = {}) {
  const calls = [];
  const openrouter = {
    models: async (options) => {
      calls.push(['models', options]);
      return { models: [], readAt: 'now', stale: false };
    },
    setKey: (key) => {
      calls.push(['setKey', key]);
      return { ok: true };
    },
  };
  const ipc = fakeIpc();
  registerFactory(ipc.ipcMain, wrappers, () => ({ engine: {}, files: {}, projectIds: () => ['p1'], ...(withService ? { openrouter } : {}) }));
  return { ipc, calls };
}

test('the model list is OpenRouter\'s, and "refresh" is passed on only when it is true', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-models', 'openrouter', { refresh: true }), { models: [], readAt: 'now', stale: false });
  await ipc.invoke('factory-models', 'openrouter', { refresh: 'yes' });
  await ipc.invoke('factory-models', 'openrouter', null);
  await ipc.invoke('factory-models', 'openrouter');
  assert.deepEqual(calls, [
    ['models', { refresh: true }],
    ['models', { refresh: false }],
    ['models', { refresh: false }],
    ['models', { refresh: false }],
  ]);
  for (const provider of ['codex', 'opencode', '', null, undefined, 7]) {
    assert.deepEqual(await ipc.invoke('factory-models', provider, {}), { error: 'Only OpenRouter has a model list.' });
  }
  assert.equal(calls.length, 4);
});

test("the key is saved, or forgotten with null, through the app's own store", async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'provider-key', provider: 'openrouter', key: KEY }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'provider-key', provider: 'openrouter', key: null }), { ok: true });
  assert.deepEqual(calls, [
    ['setKey', KEY],
    ['setKey', null],
  ]);
});

test('a key request that is not one is no action, and calls nothing', async () => {
  const { ipc, calls } = setup();
  for (const request of [
    { op: 'provider-key', provider: 'codex', key: KEY },
    { op: 'provider-key', key: KEY },
    { op: 'provider-key', provider: 'openrouter' },
    { op: 'provider-key', provider: 'openrouter', key: 5 },
    { op: 'provider-key', provider: 'openrouter', key: {} },
  ]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', request), WRONG_ACTION);
  }
  assert.deepEqual(calls, []);
});

test('without the OpenRouter service the key and the list answer that OpenCode is not set up; the key is not echoed', async () => {
  const { ipc } = setup({ withService: false });
  const saved = await ipc.invoke('factory-action', 'p1', { op: 'provider-key', provider: 'openrouter', key: KEY });
  assert.deepEqual(saved, { error: 'OpenCode is not set up in this app.' });
  assert.ok(!JSON.stringify(saved).includes(KEY));
  assert.deepEqual(await ipc.invoke('factory-models', 'openrouter', {}), { error: 'OpenCode is not set up in this app.' });
});
