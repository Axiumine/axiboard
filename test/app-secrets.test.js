// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/app-secrets.ts: the app's one secret box, made on first use, with Electron's safeStorage got only when a secret is sealed or opened.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('the box is made once, in the mode of this build and computer, and Electron is read when a secret is first sealed', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  const electron = require.resolve('electron');
  const had = require.cache[electron];
  let reads = 0;
  const fake = new Module(electron);
  fake.exports = {
    get safeStorage() {
      reads += 1;
      return {
        isAsyncEncryptionAvailable: async () => true,
        encryptStringAsync: async (text) => Buffer.from(`fake:${text}`),
        decryptStringAsync: async (data) => ({ result: data.toString().slice(5), shouldReEncrypt: false }),
      };
    },
  };
  require.cache[electron] = fake;
  Object.defineProperty(process, 'platform', { value: 'linux' });
  try {
    const { appSecrets } = require(srcPaths.file('app/app-secrets'));
    const box = appSecrets();
    assert.equal(appSecrets(), box);
    assert.equal(box.mode, 'system', 'a computer that is not a Mac seals with safeStorage');
    assert.equal(reads, 0, 'Electron is not read when the box is made');
    assert.equal(await box.available(), true);
    const sealed = await box.seal('secret');
    assert.equal(sealed, Buffer.from('fake:secret').toString('base64'));
    assert.deepEqual(await box.open(sealed), { plain: 'secret', reseal: false });
    assert.ok(reads >= 1);
  } finally {
    Object.defineProperty(process, 'platform', platform);
    if (had) require.cache[electron] = had;
    else delete require.cache[electron];
  }
});
