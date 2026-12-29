// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in's safeStorage: what it seals opens with the key of the same data folder alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { app } from '../../src/electron/app.ts';
import { safeStorage } from '../../src/electron/safe-storage.ts';

function folder(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-secrets-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  app.setPath('userData', path.join(made, 'server'));
  return path.join(made, 'server', 'secret.key');
}

test('a secret opens again, with a key only its user can read', async (t) => {
  const key = folder(t);
  assert.equal(await safeStorage.isAsyncEncryptionAvailable(), true);
  const sealed = await safeStorage.encryptStringAsync('a token');
  assert.equal(sealed.includes('a token'), false);
  assert.equal(fs.statSync(key).mode & 0o777, 0o600);
  assert.equal(fs.statSync(key).size, 32);
  fs.chmodSync(key, 0o400);
  assert.deepEqual(await safeStorage.decryptStringAsync(sealed), { result: 'a token', shouldReEncrypt: false });
  assert.equal(fs.statSync(key).mode & 0o777, 0o600);
  assert.notDeepEqual(await safeStorage.encryptStringAsync('a token'), sealed, 'a fresh nonce each time');
});

test('what another key or another program sealed does not open', async (t) => {
  folder(t);
  const sealed = await safeStorage.encryptStringAsync('a token');
  folder(t);
  await assert.rejects(safeStorage.decryptStringAsync(sealed), /save it again/);
  await assert.rejects(safeStorage.decryptStringAsync(Buffer.from('v11 sealed by the desktop app, long enough')), /save it again/);
  await assert.rejects(safeStorage.decryptStringAsync(Buffer.from('axs1')), /save it again/);
});

test('a key that is not one, or cannot be made, is said', async (t) => {
  const key = folder(t);
  fs.mkdirSync(path.dirname(key), { recursive: true });
  fs.writeFileSync(key, 'short');
  await assert.rejects(safeStorage.encryptStringAsync('x'), /is not a key/);
  fs.rmSync(key);
  fs.chmodSync(path.dirname(key), 0o500);
  try {
    if (process.getuid() !== 0) await assert.rejects(safeStorage.encryptStringAsync('x'), /EACCES/);
  } finally {
    // Before the folder is taken away (t.after runs in the order it was asked).
    fs.chmodSync(path.dirname(key), 0o700);
  }
});
