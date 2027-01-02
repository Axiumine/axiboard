// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a paired device has open, followed on disk (src/main/remote-file-watch.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteFileWatch } = require(srcPaths.file('remote-file-watch'));
const { draftId } = require(srcPaths.file('remote-drafts'));

const CART = { root: '/shop', relativePath: 'cart.ts' };
const path = '/shop/cart.ts';

function world({ probe = async () => {}, canWatch = true } = {}) {
  const watched = [];
  let sink;
  const followed = createRemoteFileWatch({
    pathOf: (place) => (place.root === '/shop' ? `/shop/${place.relativePath}` : null),
    probe,
    watches: {
      watch: (file) => {
        watched.push(`+${file}`);
        return { ok: canWatch };
      },
      unwatch: (file) => watched.push(`-${file}`),
    },
    addSink: (each) => {
      sink = each;
    },
    staged: async (file) => `staged ${file}`,
  });
  const api = createRemoteApi({ getHandler: () => null, localMethods: followed.methods });
  const device = () => {
    const heard = [];
    const client = { send: (message) => heard.push(message) };
    const call = async (method, ...params) => (await api.call(method, params, client)).result;
    return { client, heard, call };
  };
  return { watched, followed, device, changed: (...args) => sink(...args) };
}

test('a device hears of the files it has open, and of no other', async () => {
  const { device, changed, watched } = world();
  const one = device();
  const two = device();
  assert.deepEqual(await one.call('watch-open-file', CART), { ok: true, id: draftId(path) });
  changed('file-changed', [path]);
  changed('file-changed', ['/shop/other.ts']);
  changed('projects-changed', [path]);
  assert.deepEqual(one.heard, [{ event: 'open-file-changed', args: [draftId(path)] }]);
  assert.deepEqual(two.heard, []);
  assert.deepEqual(watched, [`+${path}`]);
});

test('a file open twice is followed until both let go of it', async () => {
  const { device, watched } = world();
  const { call } = device();
  const { id } = await call('watch-open-file', CART);
  await call('watch-open-file', CART);
  assert.equal(await call('unwatch-open-file', id), true);
  assert.deepEqual(watched, [`+${path}`]);
  assert.equal(await call('unwatch-open-file', id), true);
  assert.equal(await call('unwatch-open-file', id), false);
  assert.deepEqual(watched, [`+${path}`, `-${path}`]);
  assert.equal(await device().call('unwatch-open-file', id), false);
});

test('a device that goes leaves no watch, even while its file is being opened', async () => {
  let opened;
  const { device, followed, watched } = world({ probe: () => new Promise((resolve) => (opened = resolve)) });
  const { client, call } = device();
  const first = call('watch-open-file', CART);
  await Promise.resolve();
  opened();
  await first;
  const second = call('watch-open-file', { root: '/shop', relativePath: 'late.ts' });
  await Promise.resolve();
  followed.gone(client);
  opened();
  assert.equal((await second).ok, false);
  assert.deepEqual(watched, [`+${path}`, `-${path}`]);
  followed.gone({ send() {} });
});

test('what cannot be followed is said', async () => {
  assert.equal((await world().device().call('watch-open-file', { root: '/etc', relativePath: 'passwd' })).ok, false);
  const refusing = world({
    probe: async () => {
      throw new Error('EPERM');
    },
  });
  assert.equal((await refusing.device().call('watch-open-file', CART)).error, 'The file cannot be read now');
  assert.equal((await world({ canWatch: false }).device().call('watch-open-file', CART)).error, 'The file cannot be followed');
  const { call } = world().device();
  for (let n = 0; n < 50; n++) assert.equal((await call('watch-open-file', { root: '/shop', relativePath: `${n}.ts` })).ok, true);
  assert.equal((await call('watch-open-file', CART)).error, 'Too many files are open');
});

test('the marks are measured from the staged copy of a file the device may read', async () => {
  const { call } = world().device();
  assert.deepEqual(await call('get-file-change-base', CART), { base: `staged ${path}` });
  assert.deepEqual(await call('get-file-change-base', { root: '/etc', relativePath: 'passwd' }), { base: null });
});
