// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An app that somebody may be speaking to from the inside gets neither the
// screen nor the mouse and the keyboard of a Mac (src/main/screen/debugged.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { isDebugged } = require(srcPaths.file('src/main/screen/debugged'));

const app = (argv = [], url) => isDebugged({ argv: ['/Applications/Axiboard.app/Contents/MacOS/Axiboard', ...argv], inspectorUrl: () => url });

test('an inspector that is open, or a switch that opens the pages, is somebody', () => {
  assert.equal(app([], 'ws://127.0.0.1:9229/1'), true);
  for (const arg of ['--remote-debugging-port=0', '--remote-debugging-port', '-remote-debugging-port=9222', '--remote-debugging-pipe']) assert.equal(app(['--other', arg]), true, arg);
});

test('any other start is nobody', () => {
  assert.equal(app(), false);
  for (const arg of ['axiboard://pair?x=--remote-debugging-port', '--remote-debugging-portal', '/tmp/remote-debugging-port', '--hidden']) assert.equal(app([arg]), false, arg);
  // Of the process it runs in.
  assert.equal(isDebugged(), false);
});
