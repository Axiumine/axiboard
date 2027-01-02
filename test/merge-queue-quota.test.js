// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the account a fixer would run on has no quota left (src/main/app/merge-queue-quota.ts), on the app's database.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { file, underElectron: run } = require('../testing/electron-db');

test('a full window holds a fixer back, an unreadable one and OpenCode do not', async () => {
  const ran = run(`
    const { quotaCheck } = require(${file('src/main/app/merge-queue-quota')});
    const asked = [];
    const answers = { full: { five_hour: { utilization: 100 } }, free: { five_hour: { utilization: 1 } } };
    const accounts = { has: id => id !== 'unknown', configDir: id => (id === 'default' ? null : id) };
    const account = { a: 'full', b: 'free', c: 'unknown', d: null, e: 'default' };
    const full = quotaCheck({
      db, projects: { claudeAccountOf: id => account[id] }, claudeAccounts: accounts,
      usage: {
        claude: async (dir) => { asked.push(dir); return answers[dir] ?? null; },
        codex: async () => ({ rate_limit: { limit_reached: true } }),
        codexAuthMode: () => 'chatgpt',
      },
    });
    assert.deepEqual([await full('a', 'claude'), await full('b', 'claude'), await full('c', 'claude')], [true, false, false]);
    assert.equal(await full('d', 'claude'), false);
    assert.equal(await full('e', 'claude'), false);
    assert.equal(await full('b', 'codex'), true);
    assert.equal(await full('a', 'opencode'), false);
    assert.deepEqual(asked, ['full', 'free', undefined, null]);
    // The app's own readers are asked only when a check is made.
    assert.equal(typeof quotaCheck({ db, projects: {}, claudeAccounts: accounts }), 'function');
  `);
  await assert.doesNotReject(ran);
});
