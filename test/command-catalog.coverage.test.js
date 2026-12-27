// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// command-catalog.ts where test/command-catalog.test.js does not go: a plugin's skill over a built-in command,
// a snapshot with no CLIs, a session that sends no folders or no settings folder, a scan that answers nothing, and
// the small memory of folders seen lately.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCommandCatalog, mergeEntries } = require(srcPaths.file('command-catalog'));

const slash = (name) => ({ id: `claude:slash:${name}`, cli: 'claude', kind: 'slash', command: `/${name}`, name, description: name, source: 'official-docs' });
const own = (kind, name, source = 'user') => ({ id: `claude:${kind}:${source}:${name}`, cli: 'claude', kind, command: `/${name}`, name, description: name, source });
const SNAPSHOT = { clis: { claude: { generatedAt: '2026-11-25T06:00:00.000Z', entries: [slash('compact')] } } };
const ctx = { runtime: 'claude', projectPath: '/work/shop' };

test("only skills and commands replace a built-in command: an MCP server of the same name does not, and a plugin's skill says so", () => {
  const merged = mergeEntries([slash('review'), slash('mcp'), slash('init')], [own('skill', 'review', 'plugin'), own('mcp', 'mcp'), own('custom', 'init', 'project')]);
  const byId = Object.fromEntries(merged.map((e) => [e.id, e.outputBehavior]));
  assert.match(byId['claude:slash:review'], /runs a plugin skill of the same name/);
  assert.match(byId['claude:slash:init'], /runs your skill of the same name/);
  assert.equal(byId['claude:slash:mcp'], undefined);
  assert.equal(byId['claude:mcp:user:mcp'], undefined);
  assert.match(byId['claude:skill:plugin:review'], /Runs instead of the built-in \/review/);
});

test('a snapshot with no CLIs is a catalog with its note, and a snapshot that cannot be loaded is the same', () => {
  for (const loadSnapshot of [
    () => ({}),
    () => {
      throw new Error('unreadable');
    },
  ]) {
    const got = createCommandCatalog({ loadSnapshot }).forSession(ctx);
    assert.deepEqual(got.entries, []);
    assert.deepEqual(got.notes, ['The list of built-in commands could not be read.']);
    assert.equal(got.docs.generatedAt, undefined);
  }
});

test('a session that sends no added folders, a settings folder or a scan answer is read as having none', () => {
  const asked = [];
  const catalog = createCommandCatalog({
    loadSnapshot: () => SNAPSHOT,
    localScanners: {
      claude: (options) => {
        asked.push(options);
        return null;
      },
    },
  });
  assert.deepEqual(
    catalog.forSession(ctx).entries.map((e) => e.name),
    ['compact'],
  );
  assert.deepEqual(
    catalog.forSession({ ...ctx, addDirs: ['/x'], configDir: null }).entries.map((e) => e.name),
    ['compact'],
  );
  assert.deepEqual(
    catalog.forSession({ ...ctx, addDirs: ['/x'], configDir: '/cfg' }).entries.map((e) => e.name),
    ['compact'],
  );
  assert.deepEqual(asked, [
    { cwd: '/work/shop', addDirs: [] },
    { cwd: '/work/shop', addDirs: ['/x'], configDir: null },
    { cwd: '/work/shop', addDirs: ['/x'], configDir: '/cfg' },
  ]);
});

test('folders seen lately are kept only up to fifty, the oldest first out', () => {
  let scans = 0;
  const catalog = createCommandCatalog({
    loadSnapshot: () => SNAPSHOT,
    localScanners: {
      claude: () => {
        scans += 1;
        return [];
      },
    },
  });
  for (let n = 0; n <= 50; n += 1) catalog.forSession({ ...ctx, projectPath: `/work/p${n}` });
  assert.equal(scans, 51);
  catalog.forSession({ ...ctx, projectPath: '/work/p50' });
  assert.equal(scans, 51, 'the newest is still there');
  catalog.forSession({ ...ctx, projectPath: '/work/p0' });
  assert.equal(scans, 52, 'the oldest was dropped');
});
