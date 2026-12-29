// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { plainOutput, runStateLabel } = require('../shared/src/task-output.ts');

test('output is plain text: no escapes, and a redrawn line shows its last state', () => {
  assert.equal(plainOutput('\x1b[32mok\x1b[0m\r\n10%\r100%\r\n\x07\x1b]0;title\x07done'), 'ok\n100%\ndone');
  assert.equal(plainOutput('abcdef', 3), 'def');
  assert.equal(plainOutput(null), '');
});

test('the state of a run', () => {
  const run = (more) => runStateLabel({ running: false, stopRequested: false, exitCode: null, signal: null, error: null, state: '', ...more });
  assert.equal(run({ running: true }), 'running');
  assert.equal(run({ running: true, stopRequested: true }), 'stopping…');
  assert.equal(run({ error: 'no shell' }), 'failed: no shell');
  assert.equal(run({ signal: 'SIGTERM' }), 'killed (SIGTERM)');
  assert.equal(run({ exitCode: 0 }), 'exited 0');
  assert.equal(run({ exitCode: undefined, state: 'waiting' }), 'waiting');
  assert.equal(run({}), 'not running');
});
