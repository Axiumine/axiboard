// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-auth.ts that test/remote-auth.test.js leaves out: a pairing the desktop takes back, a pairing
// without a clock of its own, and a name that is empty.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const nacl = require('tweetnacl');

const { createRemoteAuth } = require(srcPaths.file('remote-auth'));

function setup(withClock = true) {
  const settings = new Map();
  const clock = { now: 1_000_000 };
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
    ...(withClock && { now: () => clock.now }),
  });
  return { auth, clock };
}

test('a pairing that is cancelled is closed, and its code no longer works', () => {
  const { auth } = setup();
  const { code } = auth.startPairing();
  assert.equal(auth.pairingOpen(), true);
  auth.cancelPairing();
  assert.equal(auth.pairingOpen(), false);
  assert.deepEqual(auth.completePairing(code, nacl.box.keyPair().publicKey, 'Phone'), { ok: false, error: 'No pairing is open' });
  auth.cancelPairing();
});

test('the clock is the system clock unless a test gives another, and a phone without a name is called Phone', () => {
  const { auth } = setup(false);
  const before = Date.now();
  const { code, expiresAt } = auth.startPairing();
  assert.ok(expiresAt > before);
  const result = auth.completePairing(code, nacl.box.keyPair().publicKey, '   ');
  assert.equal(result.ok, true);
  assert.equal(result.device.name, 'Phone');
  assert.ok(result.device.pairedAt >= before);
});
