// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop says to a phone once the handshake is done, and why it may refuse one.
const test = require('node:test');
const assert = require('node:assert/strict');

const hello = require('../shared/src/remote/hello.ts');
const protocol = require('../shared/src/remote-protocol.ts');

test('the hello module hands out the protocol version of the handshake, which stays 1', () => {
  assert.equal(hello.PROTOCOL_VERSION, protocol.PROTOCOL_VERSION);
  assert.equal(hello.PROTOCOL_VERSION, 1);
});

test('each WebSocket close code of a refused phone names its reason', () => {
  assert.deepEqual({ ...hello.REJECTIONS }, { 4002: 'protocol', 4003: 'unknown-device', 4004: 'revoked', 4005: 'pairing-failed' });
  assert.equal(hello.REJECTIONS[4001], undefined);
});
