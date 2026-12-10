// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Characterization of harnesses/index: pins what the registry returns today,
// so the TypeScript port keeps the same output for the same input.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const harnesses = require(srcPaths.file('harnesses'));
const claude = require(srcPaths.file('harnesses/claude'));
const codex = require(srcPaths.file('harnesses/codex'));
const opencode = require(srcPaths.file('harnesses/opencode'));

test('the registry exports the same names', () => {
  assert.deepEqual(Object.keys(harnesses).sort(), [
    'DEFAULT_HARNESS', 'HARNESSES', 'allHarnesses', 'availableHarnesses', 'getHarness',
    'harnessForFolder', 'progressBusyState', 'transcriptPath',
  ]);
});

test('registration order is claude, codex, opencode', () => {
  assert.deepEqual(Object.keys(harnesses.HARNESSES), ['claude', 'codex', 'opencode']);
  assert.deepEqual(harnesses.allHarnesses().map(h => h.id), ['claude', 'codex', 'opencode']);
  assert.equal(harnesses.HARNESSES.claude, claude);
  assert.equal(harnesses.HARNESSES.codex, codex);
  assert.equal(harnesses.HARNESSES.opencode, opencode);
});

test('getHarness falls back to claude for unknown or missing ids', () => {
  assert.equal(harnesses.DEFAULT_HARNESS, 'claude');
  assert.equal(harnesses.getHarness('codex'), codex);
  assert.equal(harnesses.getHarness('opencode'), opencode);
  assert.equal(harnesses.getHarness(undefined), claude);
  assert.equal(harnesses.getHarness(null), claude);
  assert.equal(harnesses.getHarness('nope'), claude);
});

test('availableHarnesses is the subset whose available() is true', () => {
  const expected = harnesses.allHarnesses().filter(h => h.available());
  assert.deepEqual(harnesses.availableHarnesses(), expected);
});

test('harnessForFolder reads the folder prefix', () => {
  assert.equal(harnesses.harnessForFolder('codex/2026/08/26'), codex);
  assert.equal(harnesses.harnessForFolder('opencode/proj_1'), opencode);
  assert.equal(harnesses.harnessForFolder('-Users-x-project'), claude);
  assert.equal(harnesses.harnessForFolder(''), claude);
  assert.equal(harnesses.harnessForFolder(undefined), claude);
  assert.equal(harnesses.harnessForFolder(42), claude);
});

test('transcriptPath dispatches on the row runtime', () => {
  assert.equal(harnesses.transcriptPath({ runtime: 'codex', sessionFile: '/tmp/x/rollout.jsonl' }), '/tmp/x/rollout.jsonl');
  assert.equal(harnesses.transcriptPath({ runtime: 'opencode', sessionId: 'ses_1' }), null);
  assert.equal(
    harnesses.transcriptPath({ sessionId: 'abc', folder: 'f', sessionFile: null }),
    claude.transcriptPath({ sessionId: 'abc', folder: 'f', sessionFile: null }),
  );
});

test('progressBusyState maps OSC 9;4 levels', () => {
  const { progressBusyState } = harnesses;
  assert.equal(progressBusyState({ level: '0', titleBusy: false }), 'idle');
  assert.equal(progressBusyState({ level: '0', titleBusy: true }), null);
  assert.equal(progressBusyState({ level: '1', titleBusy: false }), 'busy');
  assert.equal(progressBusyState({ level: '2', titleBusy: true }), 'busy');
  assert.equal(progressBusyState({ level: '3' }), 'busy');
  assert.equal(progressBusyState({ level: '4' }), null);
  assert.equal(progressBusyState({ level: 1 }), null);
  assert.equal(progressBusyState({}), null);
});
