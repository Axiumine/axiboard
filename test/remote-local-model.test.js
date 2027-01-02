// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The local models for a paired device (remote-local-model.ts): it reads which
// there are, downloads one that is offered, stops that, and tries the chosen one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const broadcast = require(paths.file('src/main/broadcast'));
const { createRemoteApi } = require(paths.file('remote-api'));
const { offerLocalModels } = require(paths.file('remote-local-model'));
const { OFFERED } = require(paths.file('src/main/local-model/catalog'));

const DEVICE = { device: { id: 'phone', name: 'Phone' } };
const [{ name: FIRST }, { name: SECOND }] = OFFERED;

function world(is = {}) {
  const state = { isRunning: true, chosen: FIRST, models: [], download: null, problem: null, ...is };
  const did = [];
  const logged = [];
  const setup = {
    state: async () => state,
    download: async (name) => {
      did.push(['download', name]);
      if (is.fails) throw new Error('no disk');
    },
    cancel: () => did.push(['cancel']),
    tryIt: async () => ({ ok: true, said: 'Open the settings', ms: 900 }),
  };
  const tell = offerLocalModels(setup, { error: (...words) => logged.push(words) });
  const api = createRemoteApi({ getHandler: () => null });
  return { state, did, logged, tell, call: async (method, ...params) => (await api.call(method, params, DEVICE)).result };
}

test('a device reads the models of the computer and those it could download, and not where they are', async () => {
  const files = [{ path: '/Users/someone/.ollama/blobs/1', bytes: 4e9 }];
  const models = [
    { name: FIRST, bytes: 4e9, about: 'Quick', isInstalled: true, files },
    { name: SECOND, bytes: 8e9, about: 'Slow', isInstalled: false, files: [] },
  ];
  const { call } = world({ models, download: { name: SECOND, done: 1, total: 2, stop: {} }, problem: 'It cannot call tools' });
  assert.deepEqual(await call('get-local-model'), {
    isRunning: true,
    problem: 'It cannot call tools',
    models: [{ name: FIRST, bytes: 4e9 }],
    all: models.map(({ name, bytes, about, isInstalled }) => ({ name, bytes, about, isInstalled })),
    download: { name: SECOND, done: 1, total: 2 },
  });
  assert.equal((await world().call('get-local-model')).download, null);
});

test('a device starts a download of a model that is offered, which goes on without it, and stops it', async () => {
  const { call, did } = world();
  assert.deepEqual([await call('download-local-model', FIRST), await call('cancel-local-model-download')], [{ error: null }, { error: null }]);
  assert.deepEqual(did, [['download', FIRST], ['cancel']]);
});

test('a download that cannot start says why, and one that is under way is not started again', async () => {
  const refused = async (is, name) => {
    const { call, did } = world(is);
    const { error } = await call('download-local-model', name);
    return [error, did.length];
  };
  assert.deepEqual(await refused({}, 'someone/else:latest'), ['The computer does not offer this model.', 0]);
  assert.deepEqual(await refused({ isRunning: false }, FIRST), ['Ollama does not answer on the computer.', 0]);
  const download = { name: FIRST, done: 0, total: 0 };
  assert.deepEqual(await refused({ download }, FIRST), [null, 0]);
  assert.match((await refused({ download }, SECOND))[0], /another model/);
});

test('a download that breaks is in the log, and the device that asked has its answer', async () => {
  const { call, logged } = world({ fails: true });
  assert.deepEqual(await call('download-local-model', FIRST), { error: null });
  assert.deepEqual(logged, [['[voice] Ollama:', 'no disk']]);
});

test('a device tries the chosen model, in which nothing is done', async () => {
  assert.deepEqual(await world().call('try-local-model'), { ok: true, said: 'Open the settings', ms: 900 });
});

test('the devices are told when a download starts and ends, and not at each part of it', (t) => {
  const told = [];
  t.after(
    broadcast.addSink((channel, args) => {
      if (channel === 'local-models-changed') told.push(args);
    }),
  );
  const { tell, state } = world();
  tell(state);
  for (const done of [0, 1, 2]) tell({ ...state, download: { name: FIRST, done, total: 2 } });
  assert.equal(told.length, 1);
  tell(state);
  assert.deepEqual(told, [[], []]);
});
