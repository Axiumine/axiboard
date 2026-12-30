// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/stats-refresh.ts that test/stats-refresh.test.js leaves out: a command that fails with an error of its
// own, and the clock of the system.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { refreshStatsCache } = require(srcPaths.file('stats-refresh'));

function cacheFile(t, stats) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-refresh-cov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'stats-cache.json');
  if (stats) fs.writeFileSync(file, JSON.stringify(stats));
  return file;
}

test('a command that throws is an error to show, and the cache that was there stays', async (t) => {
  const file = cacheFile(t, { lastComputedDate: '2026-09-06', totalSessions: 3 });
  const result = await refreshStatsCache(
    file,
    async () => {
      throw new Error('the pty is gone');
    },
    () => new Date('2026-09-07T04:00:00Z'),
  );
  assert.equal(result.statsError, 'Could not refresh stats.');
  assert.equal(result.stats.totalSessions, 3);
});

test('the clock of the system is the default one: a cache through yesterday is current, an older one that did not advance is not', async (t) => {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const current = cacheFile(t, { lastComputedDate: yesterday, totalSessions: 1 });
  assert.equal((await refreshStatsCache(current, async () => ({ error: null }))).statsError, null);
  const old = cacheFile(t, { lastComputedDate: '2020-01-01', totalSessions: 1 });
  assert.equal((await refreshStatsCache(old, async () => ({ error: null }))).statsError, 'Stats cache did not advance after refreshing.');
  const missing = cacheFile(t);
  assert.deepEqual(await refreshStatsCache(missing, async () => ({ error: null })), { stats: null, statsError: null });
});

test('a cache that the command wrote is new, however old its last day is', async (t) => {
  const file = cacheFile(t);
  const write = async () => {
    fs.writeFileSync(file, JSON.stringify({ lastComputedDate: '2020-01-01', totalSessions: 2 }));
    return { error: null };
  };
  const { stats, statsError } = await refreshStatsCache(file, write);
  assert.deepEqual([stats.totalSessions, statsError], [2, null]);
});
