// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// get-sidebar-counts (src/main/ipc/sidebar-counts.ts): the plans of every
// Claude account and the opened files, counted without reading a plan.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createClaudeAccounts } = require(srcPaths.file('claude-accounts'));
const { readPlans } = require(srcPaths.file('plans-source'));
const { register } = require(srcPaths.file('ipc/sidebar-counts'));

/** The handler over a home of its own with two accounts, `opened` files being open. */
function setup(t, opened) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sidebar-counts-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  const settings = {};
  const claudeAccounts = createClaudeAccounts({
    home,
    env: {},
    getSetting: (key) => settings[key] ?? null,
    setSetting: (key, value) => {
      settings[key] = value;
    },
  });
  claudeAccounts.add('~/.claude-work', { confirmed: true });
  const handlers = {};
  register(
    {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    () => ({ claudeAccounts, readOpenedFilesState: () => ({ opened }) }),
  );
  const write = (file) => {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), '# A plan');
  };
  return { home, write, counts: handlers['get-sidebar-counts'] };
}

test('the plans of every account, as the Plans tab lists them, and the opened files', async (t) => {
  const { home, write, counts } = setup(t, [{ filePath: '/a' }, { filePath: '/b' }]);
  for (const file of ['.claude/plans/one.md', '.claude/plans/two.md', '.claude/plans/notes.txt', '.claude-work/plans/three.md']) write(file);
  assert.deepEqual(await counts(), { plans: 3, openedFiles: ['/a', '/b'] });
  assert.equal(readPlans(path.join(home, '.claude', 'plans')).length + readPlans(path.join(home, '.claude-work', 'plans')).length, 3);
});

test('no plans folder and no file: nothing to count', async (t) => {
  assert.deepEqual(await setup(t, []).counts(), { plans: 0, openedFiles: [] });
});
