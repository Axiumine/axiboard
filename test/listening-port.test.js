// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/listening-port.ts: the port of a server that listens.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { listeningPort } = require(srcPaths.file('src/main/listening-port'));

test('the port of a TCP address', () => {
  assert.equal(listeningPort({ address: () => ({ address: '127.0.0.1', family: 'IPv4', port: 47210 }) }), 47210);
});

test('a server that does not listen, or listens on a pipe, has none', () => {
  for (const address of [null, '/tmp/pipe']) {
    assert.throws(() => listeningPort({ address: () => address }), TypeError);
  }
});
