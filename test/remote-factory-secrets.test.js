// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone sends the factory in secret never comes back, and is never written to a log: the OpenRouter key goes in through
// the `provider-key` op and out of nowhere (the state says only that one is saved), and neither the key nor the name typed to confirm
// a consent is in an answer, an error, a line of the app's log or a line of the remote server's.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { SETTINGS, enable, rig } = require('../testing/factory-wiring-rig');
const { callOf, pairPhone, startServer } = require('../testing/remote-phone-rig');

const { createRemoteApi } = require(paths.file('remote-api'));

const KEY = 'sk-or-v1-0123456789abcdef0123';
const WRONG_NAME = 'Typed-by-mistake-7731';
const LONG_KEY = `sk-or-v1-${'z'.repeat(400)}`;

const phoneOf = (r) =>
  createRemoteApi({
    getHandler: (channel) => {
      const fn = r.ipc.handlers.get(channel);
      return fn ? { fn } : null;
    },
  });

/** The requests that carry a secret or a typed name, and the ones that read the factory back: the whole surface a phone has of it. */
const REQUESTS = (key) => [
  ['factory-action', ['p1', { op: 'opencode-offered', on: true }]],
  ['factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key }]],
  ['factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: 'short' }]],
  ['factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: LONG_KEY }]],
  ['factory-action', ['p1', { op: 'consent', what: 'merge', typed: WRONG_NAME }]],
  ['factory-action', ['p1', { op: 'autonomy', from: 'assisted', to: 'merge', typed: WRONG_NAME }]],
  ['factory-action', ['p1', { op: 'consent', what: 'unprotected', typed: WRONG_NAME }]],
  ['factory-action', ['p1', { op: 'provider-consent', provider: 'opencode', on: true }]],
  ['get-factory-state', ['p1']],
  ['get-factory-work-items', ['p1', 'todo']],
  ['save-factory-settings', ['p1', SETTINGS]],
  ['factory-preflight', ['p1', '/repo']],
  ['read-factory-job-file', ['p1', '001-add', '']],
  ['factory-models', ['openrouter']],
  ['ask-factory', ['p1', 'What now?']],
  ['factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: null }]],
];

test('the OpenRouter key and the typed name are in no answer and no error of any method, and the state says only that a key is saved', async (t) => {
  const r = rig(t, { opencode: process.execPath });
  const api = phoneOf(r);
  await enable(r);
  const seen = [];
  for (const [method, params] of REQUESTS(KEY)) {
    const answer = await api.call(method, params);
    seen.push(JSON.stringify(answer));
    if (method === 'factory-action' && params[1].op === 'provider-key' && params[1].key === KEY) {
      assert.deepEqual(answer, { result: { ok: true } });
      const { result } = await api.call('get-factory-state', ['p1']);
      assert.equal(result.providers.openrouterKey, true, 'the state says a key is saved, as a boolean');
      seen.push(JSON.stringify(result));
      assert.equal(Buffer.from(r.keptSettings.get('factoryOpenrouterKey'), 'base64').toString(), `sealed:${KEY}`, 'the one place the key is kept: sealed by the keychain');
    }
  }
  assert.equal(seen.length, REQUESTS(KEY).length + 1);
  for (const text of seen) {
    assert.equal(text.includes(KEY), false, text.slice(0, 120));
    assert.equal(text.includes(WRONG_NAME), false, text.slice(0, 120));
    assert.equal(text.includes(LONG_KEY), false, text.slice(0, 120));
  }
  // Nothing the app wrote down, said or sent carries them either: the key is kept encrypted, and the logs and the notifications hold neither.
  const everything = JSON.stringify([r.warned, r.emitted, r.sent, r.fetched.map(([url]) => url), [...r.keptSettings.entries()].map(([name, value]) => [name, String(value)])]);
  assert.equal(everything.includes(KEY), false);
  assert.equal(everything.includes(WRONG_NAME), false);
});

test('in a build made on a Mac the key a phone sends is sealed with the key of the app, and the box opens it again', async (t) => {
  const { createSecretBox } = require(paths.file('secret-box'));
  const toolKey = { get: async () => Buffer.alloc(32, 7) };
  const secrets = createSecretBox({
    mode: 'tool',
    safeStorage: () => {
      throw new Error('safeStorage is not used in tool mode');
    },
    toolKey,
    random: () => Buffer.alloc(12, 3),
  });
  const r = rig(t, { opencode: process.execPath, secrets: () => secrets });
  const api = phoneOf(r);
  await enable(r);
  await api.call('factory-action', ['p1', { op: 'opencode-offered', on: true }]);
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: KEY }]), { result: { ok: true } });
  const kept = r.keptSettings.get('factoryOpenrouterKey');
  assert.match(kept, /^tool1:[A-Za-z0-9+/]+=*$/);
  assert.equal(JSON.stringify([...r.keptSettings.values()]).includes(KEY), false);
  assert.deepEqual(await secrets.open(kept), { plain: KEY, reseal: false });
});

test('a key a computer cannot keep, and a key offered where OpenCode is not offered, are refused without saying the key', async (t) => {
  for (const over of [{ keychain: false, opencode: process.execPath }, {}]) {
    const r = rig(t, over);
    const api = phoneOf(r);
    if (over.keychain === false) await api.call('factory-action', ['p1', { op: 'opencode-offered', on: true }]);
    const answer = JSON.stringify(await api.call('factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: KEY }]));
    assert.match(answer, /"error"/);
    assert.equal(answer.includes(KEY), false);
    assert.equal(JSON.stringify(r.warned).includes(KEY), false);
  }
});

test('the remote server logs the connection and never the parameters of a call: no key, no typed name', async (t) => {
  const r = rig(t, { opencode: process.execPath });
  await enable(r);
  const lines = [];
  const log = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...args) => lines.push([level, ...args.map(String)])]));
  const started = await startServer(phoneOf(r), log);
  t.after(() => started.server.stop());
  const phone = await pairPhone(started);
  t.after(() => phone.ws.close());
  assert.ok(phone.hello.methods.includes('factory-action'));
  const replies = [];
  for (const [method, params] of REQUESTS(KEY)) replies.push(JSON.stringify(await callOf(phone, method, params)));
  assert.equal(replies.length, REQUESTS(KEY).length);
  // A request the server cannot read is logged by its reason, not by what was in it.
  phone.ws.send(phone.channel.seal({ id: 99, method: 5, params: [KEY, WRONG_NAME] }));
  await new Promise((resolve) => phone.ws.once('close', resolve));
  assert.ok(lines.length >= 3, 'the server did log the connection');
  const logged = JSON.stringify(lines);
  assert.equal(logged.includes(KEY), false);
  assert.equal(logged.includes(WRONG_NAME), false);
  assert.equal(
    replies.some((text) => text.includes(KEY) || text.includes(WRONG_NAME)),
    false,
  );
  assert.equal(JSON.stringify(r.warned).includes(KEY), false);
});
