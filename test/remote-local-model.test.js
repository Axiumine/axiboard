// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local models for a phone (remote-local-model.ts): it reads which there
// are, and starts neither a download nor a try.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('remote-api'));
const { offerLocalModels } = require(paths.file('remote-local-model'));

const phone = { device: { id: 'phone', name: 'Phone' } };

test('a phone reads the models the computer has, and not those it could download', async () => {
  const models = [
    { name: 'small', bytes: 4e9, about: 'Quick', isInstalled: true },
    { name: 'large', bytes: 8e9, about: 'Slow', isInstalled: false },
  ];
  offerLocalModels({ state: async () => ({ isRunning: true, chosen: 'small', models, download: { name: 'large', done: 1, total: 2 }, problem: 'It cannot call tools' }) });
  const api = createRemoteApi({ getHandler: () => null });
  assert.deepEqual((await api.call('get-local-model', [], phone)).result, { isRunning: true, problem: 'It cannot call tools', models: [{ name: 'small', bytes: 4e9 }] });
});

test('a phone can neither download a model nor try one', async () => {
  const api = createRemoteApi({
    getHandler: () => async () => {
      throw new Error('reached');
    },
  });
  for (const [method, params] of [
    ['download-local-model', ['small']],
    ['cancel-local-model-download', []],
    ['try-local-model', []],
  ]) {
    const { result, error } = await api.call(method, params, phone);
    assert.equal(result, undefined);
    assert.match(String(error?.message ?? error), /not|unknown/i, method);
  }
});
