// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of the prompt improver's button on the phone and in the terminal (shared/prompt-improver-button).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/prompt-improver-button.ts');
const { DEFAULT_SETTINGS } = require('../shared/src/prompt-improver-model.ts');

const settings = { ...DEFAULT_SETTINGS, models: { ...DEFAULT_SETTINGS.models } };

test('only a CLI session, with the improver on', () => {
  assert.equal(M.canImprove({ type: 'session', runtime: 'codex' }, settings), true);
  assert.equal(M.canImprove({ type: 'session', runtime: null }, settings), true);
  assert.equal(M.canImprove({ type: 'terminal', runtime: null }, settings), false);
  assert.equal(M.canImprove({ type: 'session', runtime: 'gemini' }, settings), false);
  assert.equal(M.canImprove({ type: 'session', runtime: 'claude' }, { ...settings, enabled: false }), false);
  assert.equal(M.canImprove(null, settings), false);
  assert.equal(M.canImprove({ runtime: 'claude' }, null), false);
});

test('Undo while the field holds the rewrite untouched', () => {
  const done = { phase: 'done', original: 'fix it', improved: 'Fix the login bug.' };
  assert.equal(M.canUndo(done, 'Fix the login bug.'), true);
  assert.equal(M.canUndo(done, 'Fix the login bug. And more'), false);
  assert.equal(M.canUndo({ phase: 'idle' }, 'x'), false);
  assert.equal(M.canUndo({ phase: 'running', sent: 'x' }, 'x'), false);
});

test('a text changed during the run is not replaced without asking', () => {
  assert.equal(M.changedMeanwhile('fix it', 'fix it'), false);
  assert.equal(M.changedMeanwhile('fix it', 'fix it now'), true);
});

test('the wait is a little longer than the computer’s', () => {
  assert.equal(M.improveTimeoutMs({ timeoutSec: 60 }), 80_000);
  assert.equal(M.improveTimeoutMs({ timeoutSec: 1.5 }), 140_000);
  assert.equal(M.improveTimeoutMs(null), 140_000);
});

test('the engine and the question say which CLI rewrites, and that nothing is sent', () => {
  assert.equal(M.engineOf({ engine: 'session' }, 'opencode'), 'opencode');
  assert.equal(M.engineOf({ engine: 'codex' }, 'claude'), 'codex');
  assert.equal(M.engineOf({ engine: 'gemini' }, 'gemini'), 'claude');
  assert.equal(M.engineOf(null, undefined), 'claude');
  const asked = M.confirmText({ ...settings, engine: 'session', context: 'none' }, 'codex');
  assert.equal(asked.title, 'Improve this prompt?');
  assert.match(asked.message, /^Codex on the computer rewrites it with the prompt only, using your subscription\./);
  assert.match(asked.message, /nothing is sent/);
  assert.match(M.confirmText({ ...settings, engine: 'claude', context: 'recent' }).message, /with the last turns of the conversation/);
});
