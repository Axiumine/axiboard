// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File for a paired device (src/main/remote-quick-open.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteQuickOpen } = require(srcPaths.file('remote-quick-open'));

function world() {
  const read = [];
  const clock = { now: 0 };
  const names = async (folders) => {
    read.push(folders);
    return folders.map((folder) => ({ folder, files: ['src/cart.ts', 'src/cart.test.ts', 'README.md'] }));
  };
  const api = createRemoteApi({ getHandler: () => null, localMethods: createRemoteQuickOpen({ roots: () => ['/shop', '/site'], names, now: () => clock.now }) });
  return { read, clock, find: async (...params) => api.call('find-project-files', params) };
}

test('the files that answer come likeliest first, from the folders a device reads alone', async () => {
  const { find, read } = world();
  const { result } = await find(['/shop', '/etc'], 'cart');
  assert.deepEqual(result, {
    files: [
      { folder: '/shop', rel: 'src/cart.ts' },
      { folder: '/shop', rel: 'src/cart.test.ts' },
    ],
    total: 3,
  });
  assert.deepEqual(read, [['/shop']]);
  assert.equal((await find(['/shop'], 'cart', 1)).result.files.length, 1);
  assert.deepEqual((await find(['/shop'], '')).result.files, []);
  assert.match((await find(['shop'], 'cart')).error, /Wrong parameter/);
});

test('the names are read once for the letters typed one after the other', async () => {
  const { find, read, clock } = world();
  await Promise.all([find(['/shop'], 'c'), find(['/shop'], 'ca')]);
  clock.now = 9000;
  await find(['/shop'], 'car');
  assert.equal(read.length, 1);
  await find(['/shop', '/site'], 'car');
  clock.now = 30_000;
  await find(['/shop', '/site'], 'cart');
  assert.equal(read.length, 3);
});
