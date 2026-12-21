// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/ide-bridge-incoming.ts: what each end of the IDE bridge takes from the other.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { isFromApp, isFromBridge } = require(srcPaths.file('src/main/ide-bridge-incoming'));

const server = { key: 'k', port: 1, folders: ['/a'], connected: false };

test('each kind of message of the app is taken with what it needs', () => {
  for (const good of [{ t: 'open', rid: 1, key: 'k' }, { t: 'close', key: 'k' }, { t: 'reply', key: 'k', callId: 2 }, { t: 'shutdown' }]) {
    assert.equal(isFromApp(good), true, good.t);
  }
  for (const bad of [null, 'open', [], {}, { t: 'hello' }, { t: 'open', key: 'k' }, { t: 'open', rid: 1 }, { t: 'close' }, { t: 'reply', key: 'k' }]) {
    assert.equal(isFromApp(bad), false, JSON.stringify(bad));
  }
});

test('each kind of message of the bridge is taken with what it needs', () => {
  const good = [
    { t: 'welcome', protocol: 1, version: '1.0.0', pid: 2, servers: [server] },
    { t: 'opened', rid: 1, key: 'k', port: 2 },
    { t: 'failed', rid: 1, error: 'no port' },
    { t: 'call', key: 'k', callId: 1, name: 'openFile' },
    { t: 'cli', key: 'k', connected: true },
  ];
  for (const message of good) assert.equal(isFromBridge(message), true, message.t);
  for (const message of good) assert.equal(isFromBridge({ t: message.t }), false, message.t);
  assert.equal(isFromBridge({ ...good[0], servers: [{ ...server, folders: [1] }] }), false);
  assert.equal(isFromBridge(null), false);
});
