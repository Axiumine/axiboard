// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The renderer's table of CLIs (ui/utils.ts, which has the same CLIs section utils.js had), with the icons it draws from:
// the page's utils.js and icons.js as the harnesses build them from the modules (testing/page-helpers.js).
function load() {
  const source = fs.readFileSync(srcPaths.file('src/renderer/ui/utils.ts'), 'utf8');
  const start = source.indexOf('// --- CLIs ---');
  const end = source.indexOf('// --- end CLIs ---');
  assert.ok(start >= 0 && end > start, 'utils.ts has a CLIs section');
  const context = vm.createContext({});
  vm.runInContext('var window = globalThis;', context);
  vm.runInContext('globalThis.SessionConfig = { PERMISSION_MODES: [], CODEX_SANDBOX_MODES: [], CODEX_APPROVAL_POLICIES: [] };', context);
  for (const name of ['icons.js', 'utils.js']) vm.runInContext(fs.readFileSync(srcPaths.file('public/' + name), 'utf8'), context);
  return context;
}

test('every CLI has its name, and OpenCode comes after Codex', () => {
  const c = load();
  assert.deepEqual([...c.LAUNCH_CLIS], ['claude', 'codex', 'opencode']);
  assert.equal(c.harnessLabel('claude'), 'Claude');
  assert.equal(c.harnessLabel('codex'), 'Codex');
  assert.equal(c.harnessLabel('opencode'), 'OpenCode');
  // Rows written before the runtime column existed are Claude's.
  assert.equal(c.harnessLabel(undefined), 'Claude');
  assert.equal(c.harnessLabel('gemini'), 'gemini');
});

test('every CLI has its own mark', () => {
  const c = load();
  assert.equal(c.harnessIcon('codex', 14, 'x'), c.ICONS.codex(14, 'x'));
  assert.equal(c.harnessIcon('claude', 12), c.ICONS.claude(12, ''));
  const mark = c.harnessIcon('opencode', 13, 'opencode-icon');
  assert.match(mark, /^<svg class="opencode-icon" width="13" height="13"/);
  assert.notEqual(mark, c.ICONS.claude(13, 'opencode-icon'));
  assert.equal(c.harnessIcon('gemini', 14), c.ICONS.claude(14, ''));
  assert.equal(c.cliIconClass('claude'), '');
  assert.equal(c.cliIconClass('opencode'), 'opencode-icon');
});

test('OpenCode sessions cannot be forked yet', () => {
  const c = load();
  assert.equal(c.cliCanFork('claude'), true);
  assert.equal(c.cliCanFork('codex'), true);
  assert.equal(c.cliCanFork(undefined), true);
  assert.equal(c.cliCanFork('opencode'), false);
});
