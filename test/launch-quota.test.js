// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The usage limit on sessions started by sessions.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { createLaunchQuota } = require(srcPaths.file('launch-quota'));
const { LaunchLimits } = require(srcPaths.file('launch-limits'));

const week = (percent) => ({ seven_day: { utilization: percent } });

function quota(over = {}) {
  const asked = [];
  const read = createLaunchQuota({
    claudeUsage: async (dir) => {
      asked.push(dir);
      return week(40);
    },
    codexUsage: async () => ({ rate_limit: { secondary_window: { used_percent: 70, limit_window_seconds: 604800 } } }),
    codexAuthMode: () => 'chatgpt',
    claudeAccountOf: (id) => ({ work: 'w', home: 'default', gone: 'x' })[id] ?? null,
    accounts: { has: (id) => id === 'w' || id === 'default', configDir: (id) => (id === 'w' ? '/config/w' : null) },
    now: () => 1000,
    ...over,
  });
  return { read, asked };
}

test('each CLI is read from its own account, and a project from its Claude account', async () => {
  const { read, asked } = quota();
  assert.equal((await read('claude', 'work')).weekPercent, 40);
  await read('claude', 'gone');
  await read('claude', null);
  await read('claude', 'home');
  await read('claude', null, 'default');
  assert.deepEqual(asked, ['/config/w', undefined, null], "no account chosen is the app's own, and not ~/.claude");
  assert.equal((await read('codex', 'work')).weekPercent, 70);
  assert.equal((await read('opencode', 'work')).weekPercent, null);
});

const settings = (agentSessionsQuotaPercent) => ({ agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10, agentSessionsQuotaPercent });
const limitsWith = (usage) => new LaunchLimits({ db: { getMeta: () => null, countLaunchedBy: () => 0 }, liveStates: () => [], usage });
const reading =
  (sessionPercent, weekPercent, resetsAt = null) =>
  async () => ({ sessionPercent, weekPercent, resetsAt });

test('at the limit or over, the refusal names the full window', async () => {
  const refusal = (usage) => limitsWith(usage).quotaRefusal('claude', 'p', settings(80));
  assert.match(await refusal(reading(80, 10, '2026-01-01T10:00:00.000Z')), /at 80% of the 5-hour limit \(it resets at 2026-01-01T10:00:00.000Z\).*from 80%/);
  assert.match(await refusal(reading(90.4, null)), /at 90% of the 5-hour limit, and/);
  assert.match(await refusal(reading(10, 85)), /at 85% of the weekly limit/);
  assert.equal(await refusal(reading(79, 79)), null);
  assert.equal(await refusal(reading(null, null)), null);
});

test('with no limit set, or nothing to read the usage with, nothing is asked and nothing refused', async () => {
  const never = async () => assert.fail('asked');
  assert.equal(await limitsWith(never).quotaRefusal('claude', null, settings(0)), null);
  assert.equal(await limitsWith(never).quotaRefusal('claude', null, settings(undefined)), null);
  assert.equal(await limitsWith(undefined).quotaRefusal('claude', null, settings(1)), null);
});
