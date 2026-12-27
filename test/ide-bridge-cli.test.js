// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's side of the CLIs of the IDE bridge (src/main/ide-bridge-cli.ts), on a server that is made up.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createCliSide } = require(srcPaths.file('ide-bridge-cli'));

test('an error of the socket server of a session is logged with its port, and does not take the bridge down', () => {
  const errors = [];
  const wss = new EventEmitter();
  createCliSide({ send() {} }, { info() {}, error: (...args) => errors.push(args) }).wire({ port: 4711, wss, calls: new Map() });
  const failure = new Error('too many open files');
  assert.doesNotThrow(() => wss.emit('error', failure));
  assert.deepEqual(errors, [['server 4711 failed', failure]]);
});
