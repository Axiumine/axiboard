// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What of the global settings and CBM's settings a paired phone may call (remote-settings.js).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

require(srcPaths.file('remote-settings'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { FIELDS, KNOWLEDGE_CONFIG_FIELDS, validateFolderPatch } = require(srcPaths.file('public/settings-model'));

const CHANNELS = ['get-global-settings', 'set-global-settings', 'get-knowledge-binary', 'get-knowledge-config', 'set-knowledge-config', 'set-setting', 'get-setting', 'set-knowledge-global', 'knowledge-pick-binary', 'knowledge-download-binary', 'knowledge-install-agents', 'knowledge-lens'];

function setup() {
  const calls = [];
  const registry = new Map(
    CHANNELS.map((channel) => [
      channel,
      {
        fn: (_e, ...args) => {
          calls.push([channel, ...args]);
          return { ok: true };
        },
      },
    ]),
  );
  return { api: createRemoteApi({ getHandler: (channel) => registry.get(channel) || null }), calls };
}

test('a phone reads the global settings and saves a change', async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.call('get-global-settings', []), { result: { ok: true } });
  assert.deepEqual(await api.call('set-global-settings', [{ visibleSessionCount: 8 }]), { result: { ok: true } });
  assert.deepEqual(calls, [['get-global-settings'], ['set-global-settings', { visibleSessionCount: 8 }]]);
});

test('a patch must be a plain object of a reasonable size; the values are checked by the patch', async () => {
  const { api, calls } = setup();
  assert.match((await api.call('set-global-settings', [['x']])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-global-settings', ['x'])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-global-settings', [null])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-global-settings', [{ preLaunchCmd: 'x'.repeat(200000) }])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-global-settings', [])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-global-settings', [{}, {}])).error, /parameter/i);
  assert.equal(calls.length, 0);
});

test('what is about who sits at the computer is changed from a phone too', async () => {
  const { api, calls } = setup();
  const patches = [{ agentsSeeScreen: true }, { axiboardUsesScreen: false }, { voiceAlwaysListening: true }, { voiceLanguage: 'it', voiceShortcut: '' }, { voiceMicrophone: 'USB' }, { voiceMayWrite: true }];
  for (const patch of patches) assert.deepEqual(await api.call('set-global-settings', [patch]), { result: { ok: true } }, JSON.stringify(patch));
  assert.deepEqual(
    calls.map(([, patch]) => patch),
    patches,
  );
});

test('of the voice, a phone saves the language, and chooses the engine with the method that looks after the microphone', async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.call('set-global-settings', [{ voiceLanguage: 'it' }]), { result: { ok: true } });
  for (const patch of [{ voiceEngine: 'parakeet-ultra' }, { voiceLanguage: 'it', voiceEngine: '' }]) assert.match((await api.call('set-global-settings', [patch])).error, /Wrong parameter 1/);
  assert.deepEqual(calls, [['set-global-settings', { voiceLanguage: 'it' }]]);
});

test('no setting of the voice hides in those of a folder', () => {
  for (const { key, folder } of FIELDS.filter(({ tab }) => tab === 'voice')) {
    assert.equal(folder, false, key);
    assert.equal(validateFolderPatch({ [key]: key === 'voiceAlwaysListening' ? true : 'x' }).ok, false, key);
  }
});

test("a phone reads CBM's settings and changes the ones the catalog lists", async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.call('get-knowledge-binary', []), { result: { ok: true } });
  assert.deepEqual(await api.call('get-knowledge-config', []), { result: { ok: true } });
  assert.deepEqual(await api.call('set-knowledge-config', ['auto_index', 'true']), { result: { ok: true } });
  assert.deepEqual(await api.call('set-knowledge-config', ['auto_index', '']), { result: { ok: true } }, 'an empty value passes the shape check; knowledge.js judges it');
  for (const field of KNOWLEDGE_CONFIG_FIELDS) {
    assert.deepEqual(await api.call('set-knowledge-config', [field.key, 'x']), { result: { ok: true } }, field.key);
  }
  const before = calls.length;
  assert.match((await api.call('set-knowledge-config', ['ui_enabled', 'true'])).error, /Wrong parameter 1/, 'the Lens stays on the desktop');
  assert.match((await api.call('set-knowledge-config', ['ui_port', '9749'])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-knowledge-config', ['nope', 'x'])).error, /Wrong parameter 1/);
  assert.match((await api.call('set-knowledge-config', ['auto_index', 'x'.repeat(65)])).error, /Wrong parameter 2/);
  assert.match((await api.call('set-knowledge-config', ['auto_index', true])).error, /Wrong parameter 2/);
  assert.match((await api.call('set-knowledge-config', ['auto_index'])).error, /Wrong parameter 2/);
  assert.equal(calls.length, before);
});

test('the generic settings, the program, the installer and the Lens stay off the phone', async () => {
  const { api, calls } = setup();
  const before = calls.length;
  for (const method of ['set-setting', 'get-setting', 'set-knowledge-global', 'knowledge-pick-binary', 'knowledge-download-binary', 'knowledge-install-agents', 'knowledge-lens']) {
    assert.match((await api.call(method, [])).error, /Not available remotely/, method);
    assert.equal(api.capabilities().includes(method), false, method);
  }
  assert.equal(calls.length, before);
});

test('phones hear global-settings-changed', () => {
  const { api } = setup();
  assert.equal(api.forwardsEvent('global-settings-changed'), true);
});
