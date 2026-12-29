// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/local-client.ts: the remote API handed to a client in this process, when one asked for it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { offerLocalClient, onLocalClient } = require(srcPaths.file('src/main/local-client.ts'));

test('the parts go to whoever asked for them, and nowhere in the desktop app', () => {
  offerLocalClient({ desktopName: 'nobody asked' });
  const got = [];
  onLocalClient((parts) => got.push(parts.desktopName));
  offerLocalClient({ desktopName: 'server' });
  onLocalClient(null);
  offerLocalClient({ desktopName: 'gone' });
  assert.deepEqual(got, ['server']);
});
