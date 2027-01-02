// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keyboard shortcuts of the computer as a paired device reads and changes them (src/main/remote-shortcuts.ts), on the
// real store: what is refused at the computer is refused to a device.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createShortcuts } = require(paths.file('src/main/shortcuts-store.ts'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));
const { offerShortcuts } = require(paths.file('src/main/remote-shortcuts'));

function setup({ isMac = true } = {}) {
  let saved = null;
  const told = [];
  const shortcuts = createShortcuts({ getSetting: () => saved, setSetting: (_key, value) => (saved = value), emit: (...args) => told.push(args), mac: isMac });
  offerShortcuts({ shortcuts, isMac });
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (method, ...params) => {
    const { result, error } = await api.call(method, params, { device: { id: 'phone' } });
    return error ?? result;
  };
  return { api, call, told, saved: () => saved };
}

test('a device reads what was changed, and whether the keys are those of a Mac', async () => {
  const { call } = setup();
  assert.deepEqual(await call('get-computer-shortcuts'), { isMac: true, changes: {} });
  await call('set-computer-shortcut', 'fork', { keys: 'Cmd+Digit1' });
  assert.deepEqual(await call('get-computer-shortcuts'), { isMac: true, changes: { fork: 'Cmd+Digit1' } });
  assert.equal((await setup({ isMac: false }).call('get-computer-shortcuts')).isMac, false);
});

test('a command gets keys, none, or its first ones again, and every window is told', async () => {
  const { call, told, saved } = setup();
  assert.deepEqual(await call('set-computer-shortcut', 'new', { keys: null }), { ok: true });
  assert.deepEqual(saved(), { new: null });
  assert.deepEqual(await call('set-computer-shortcut', 'new', { isFirst: true }), { ok: true });
  assert.deepEqual(saved(), {});
  assert.deepEqual(told, [
    ['shortcuts-changed', { new: null }],
    ['shortcuts-changed', {}],
  ]);
});

test("another command's keys are taken only when the device says so", async () => {
  const { call, saved } = setup();
  assert.deepEqual(await call('set-computer-shortcut', 'fork', { keys: 'Cmd+KeyN' }), { ok: false, usedBy: 'new' });
  assert.deepEqual(saved(), null);
  assert.deepEqual(await call('set-computer-shortcut', 'fork', { keys: 'Cmd+KeyN', take: true }), { ok: true });
  assert.deepEqual(saved(), { new: null, fork: 'Cmd+KeyN' });
});

test('what the computer refuses, a device is refused', async () => {
  const { call } = setup();
  assert.match((await call('set-computer-shortcut', 'fork', { keys: 'Cmd+KeyC' })).error, /already/);
  assert.match((await call('set-computer-shortcut', 'fork', { keys: 'nonsense' })).error, /combination/);
  assert.match((await call('set-computer-shortcut', 'gone', { keys: null })).error, /command/);
  assert.match(await call('set-computer-shortcut', 'fork', { keys: 'K'.repeat(65) }), /Wrong parameter 2/);
  assert.match(await call('set-computer-shortcut', 'fork', { keys: null, more: true }), /Wrong parameter 2/);
});

test('all of them go back to the first keys, and a device hears of a change', async () => {
  const { api, call, saved } = setup();
  await call('set-computer-shortcut', 'fork', { keys: 'Cmd+Digit1' });
  assert.deepEqual(await call('reset-computer-shortcuts'), { ok: true });
  assert.deepEqual(saved(), {});
  assert.ok(api.forwardsEvent('computer-shortcuts-changed'));
  assert.ok(!api.forwardsEvent('shortcuts-changed'), 'that one is for the windows');
});
