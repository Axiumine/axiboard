// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/command-catalog-use.ts: what the phone app and the terminal interface do with a session's command catalog.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const M = require(paths.file('shared/src/command-catalog-use'));
const { versionAtLeast } = require(paths.file('shared/src/command-catalog-model'));

test('which sessions have a catalog', () => {
  assert.equal(M.hasCommandCatalog(['claude'], { type: 'cli', runtime: null }), true);
  assert.equal(M.hasCommandCatalog(['claude'], { type: 'cli', runtime: 'codex' }), false);
  assert.equal(M.hasCommandCatalog(['claude'], { type: 'terminal' }), true);
  assert.equal(M.hasCommandCatalog([], { type: 'terminal' }), false);
  assert.equal(M.hasCommandCatalog(['claude'], { type: 'terminal', otherCli: { id: 'mine', name: 'Mine' } }), false, 'a CLI the user added');
  assert.equal(M.hasCommandCatalog(['claude'], null), false);
});

test('Run writes the command, waits, then Enter', async () => {
  const writes = [];
  const waits = [];
  await M.runCommand(
    (data) => writes.push(data),
    '/compact ',
    async (ms) => waits.push(ms),
  );
  assert.deepEqual([writes, waits], [['/compact', '\r'], [80]]);
});

test('the tab shown and the Not used filter', () => {
  const tabs = [{ id: 'commands' }, { id: 'custom' }];
  assert.equal(M.shownTab(tabs, 'custom'), 'custom');
  assert.equal(M.shownTab(tabs, 'mcp'), 'commands');
  assert.equal(M.shownTab([], null), null);
  const usage = { a: { used: { count: 0 } }, b: { used: { count: 1 } }, c: {} };
  assert.equal(M.countsUse('custom', '', usage), true);
  assert.equal(M.countsUse('custom', 'x', usage), false);
  assert.equal(M.countsUse('mcp', '', usage), false);
  assert.equal(M.countsUse('custom', '', null), false);
  assert.equal(M.countsUse('custom', '', { c: {} }), false);
  assert.deepEqual(M.notUsed([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], usage), [{ id: 'a' }]);
  assert.deepEqual(M.notUsed([{ id: 'a' }], null), []);
  assert.deepEqual(
    ['danger', 'newer', 'source', 'bundled', 'menu'].map((id) => M.isRowBadge({ id })),
    [true, true, true, true, false],
  );
});

test('the version and the footnote', () => {
  assert.equal(M.catalogVersion(null), null);
  assert.equal(M.catalogVersion({ version: {} }), null);
  assert.equal(M.catalogVersion({ version: { installed: '1.0.0' } }), '1.0.0');
  assert.equal(M.catalogVersion({ version: { session: '2.0.0', installed: '1.0.0' } }), '2.0.0');
  const day = new Date('2026-03-04T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const footnote = (docs, version = {}) => M.catalogFootnote({ cli: 'codex', version, docs });
  assert.equal(footnote({}), 'Codex');
  assert.equal(footnote({ generatedAt: '2026-03-04T12:00:00Z' }, { installed: '1.2.3' }), `Codex 1.2.3 · docs of ${day}`);
  assert.equal(footnote({ generatedAt: 'x', refreshedAt: '2026-03-04T12:00:00Z' }), `Codex · docs of ${day}`);
  assert.equal(footnote({ generatedAt: 'not a date' }), 'Codex · docs of ');
});

test('versions compare part by part', () => {
  assert.equal(versionAtLeast('2.1.3', '2.1.3'), true);
  assert.equal(versionAtLeast('2.1.2', '2.1.3'), false);
  assert.equal(versionAtLeast('3.0.0', '2.9.9'), true);
  assert.equal(versionAtLeast('2.0.9', '2.1.0'), false);
});
