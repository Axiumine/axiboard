// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The provider-consent op of the Factory tab (src/main/factory/ipc.ts): the project's consent that its code goes to Codex or
// OpenCode, given or taken back; every argument is checked before the engine is called.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');

const { registerFactory } = require(paths.file('src/main/factory/ipc'));

function setup() {
  const calls = [];
  const engine = {
    providerConsent: (...args) => {
      calls.push(args);
      return { ok: true };
    },
    offerOpencode: (...args) => {
      calls.push(['offer', ...args]);
      return { ok: true };
    },
  };
  const ipc = fakeIpc();
  registerFactory(ipc.ipcMain, wrappers, () => ({ engine, files: { list: () => [] }, projectIds: () => ['p1'] }));
  return { ipc, calls };
}

test('the consent to send the code to Codex or OpenCode reaches the engine, on or off', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'provider-consent', provider: 'codex', on: true }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'provider-consent', provider: 'opencode', on: false }), { ok: true });
  assert.deepEqual(calls, [
    ['p1', 'codex', true],
    ['p1', 'opencode', false],
  ]);
});

test('a consent for any other provider, or with no clear answer, is not an action of the factory', async () => {
  const { ipc, calls } = setup();
  const wrong = { error: 'This is not an action of the factory.' };
  for (const action of [
    { op: 'provider-consent', provider: 'claude', on: true },
    { op: 'provider-consent', provider: 'codex' },
    { op: 'provider-consent', provider: 'codex', on: 'yes' },
    { op: 'provider-consent', on: true },
    { op: 'provider-consent', provider: ['codex'], on: true },
  ]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', action), wrong, JSON.stringify(action));
  }
  assert.deepEqual(calls, []);
});

test('offering OpenCode to a project is an action with a clear on or off, and nothing else is', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'opencode-offered', on: true }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'opencode-offered', on: false }), { ok: true });
  assert.deepEqual(calls, [
    ['offer', 'p1', true],
    ['offer', 'p1', false],
  ]);
  const wrong = { error: 'This is not an action of the factory.' };
  for (const action of [{ op: 'opencode-offered' }, { op: 'opencode-offered', on: 'yes' }, { op: 'opencode-offered', on: 1 }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', action), wrong, JSON.stringify(action));
  }
  assert.equal(calls.length, 2);
});
