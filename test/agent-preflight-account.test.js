// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The account of an agent's start as the check sees it (agents/preflight.ts): whose it is, whether it is signed in, how
// it is paid, and what is left of its usage, also when the usage does not come.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { profileOf, requestOf, folderOf, reading, setUp, codesOf } = require('./helpers/agent-preflight-rig');

const accountUsed = async (parts, more) => {
  const { check, asked } = setUp(parts);
  await check.check(requestOf(more));
  return asked.billing[0].account;
};

test("the session's choice wins, then the project's account, then the agent's, then the shell's", async () => {
  const profile = profileOf({ claudeConfigDir: '/acc/agent' });
  const folder = folderOf({ projectAccount: '/acc/project' });
  assert.equal(await accountUsed({ profile, folder }, { claudeConfigDir: '/acc/chosen' }), '/acc/chosen');
  assert.equal(await accountUsed({ profile, folder }), '/acc/project');
  assert.equal(await accountUsed({ profile }), '/acc/agent');
  assert.equal(await accountUsed({}), 'shell-account');
  assert.equal(await accountUsed({ profile }, { bySession: true }), 'shell-account', "a session does not spend the agent's account");
});

test('an account somebody chose that no longer exists stops, saying where to choose another', async () => {
  const cases = [
    [{}, { claudeConfigDir: '/gone/c' }, 'chosen-account-gone', /Choose another account/],
    [{ folder: folderOf({ projectAccount: '/gone/p' }) }, {}, 'project-account-gone', /menu of the project/],
    [{ profile: profileOf({ claudeConfigDir: '/gone/a', status: 'archived' }) }, {}, 'account-gone', /agent's Settings/],
  ];
  for (const [parts, more, code, where] of cases) {
    const { check, asked } = setUp(parts);
    const answer = await check.check(requestOf(more));
    const last = answer.problems.at(-1);
    assert.deepEqual([answer.ok, last.code, answer.account], [false, code, null]);
    assert.match(last.text, where);
    assert.deepEqual(asked.billing, [], 'nothing is read of a folder that is not known');
  }
});

test('what the shell has is not refused, even when the app does not know it', async () => {
  const { check } = setUp({ accounts: { has: () => false, label: (id) => id, signedIn: () => true, lastUsedIn: () => '/gone/shell' } });
  assert.equal((await check.check(requestOf())).ok, true);
});

test('a login that is not seen is a warning, but not where a key pays or another CLI keeps it', async () => {
  const unknown = async () => ({ billing: 'unknown', hasKey: false });
  const accounts = { has: () => true, label: (id) => id, signedIn: () => false, lastUsedIn: () => 'work' };
  const of = async (parts, more) => codesOf(await setUp(parts).check.check(requestOf(more)));
  assert.deepEqual(await of({ accounts, billing: unknown }), ['warn:login-not-seen']);
  assert.deepEqual(await of({ accounts }), [], 'a subscription is a login');
  assert.deepEqual(await of({ accounts, billing: async () => ({ billing: 'unknown', hasKey: true }) }), ['warn:api-key-in-shell']);
  assert.deepEqual(await of({ accounts: { ...accounts, signedIn: () => true }, billing: unknown }), []);
  assert.deepEqual(await of({ codexAuthMode: () => null }, { cli: 'codex' }), ['warn:login-not-seen']);
  assert.deepEqual(await of({ accounts, billing: unknown }, { cli: 'opencode' }), []);
});

test('a key in the environment of the shell is said, as sure or as possible', async () => {
  const of = async (billing) => (await setUp({ billing: async () => ({ billing, hasKey: true }) }).check.check(requestOf())).problems.map((one) => one.text).join();
  assert.match(await of('usage'), /Claude Code bills this session by use/);
  assert.match(await of('unknown'), /Claude Code may bill this session by use/);
  assert.equal(await of('subscription'), '');
});

test('a used up window stops, naming whose it is and when it comes back', async () => {
  const of = async (read, more) => (await setUp({ usage: async () => read }).check.check(requestOf(more))).problems;
  const [week] = await of(reading(100, 100));
  assert.equal(week.code, 'quota-full');
  assert.match(week.text, /^The weekly limit of the Claude account label:shell-account is used up.*another account/);
  assert.match((await of(reading(100, null, '18:00')))[0].text, /^The 5-hour limit \(it resets at 18:00\)/);
  const [codex] = await of(reading(101, 0), { cli: 'codex' });
  assert.match(codex.text, /^The 5-hour limit of your Codex login is used up\. Wait for it, or run/);
  assert.deepEqual(await of(reading(99, 99)), []);
  assert.deepEqual(await of(reading(null, null)), []);
});

test('the usage is read for the account of the start, and not at all where there is no window to fill', async () => {
  const claude = setUp();
  await claude.check.check(requestOf());
  assert.deepEqual(claude.asked.usage, [['claude', 'p1', 'shell-account']]);
  for (const [parts, more] of [
    [{ billing: async () => ({ billing: 'usage', hasKey: false }) }, {}],
    [{}, { cli: 'opencode' }],
  ]) {
    const { check, asked } = setUp(parts);
    await check.check(requestOf(more));
    assert.deepEqual(asked.usage, []);
  }
});

test('a usage that fails does not hold the start', async () => {
  const { check } = setUp({ usage: async () => Promise.reject(new Error('offline')) });
  assert.equal(await check.refusal(requestOf()), null);
});

test('a slow usage is waited for longer by a window than by a launch with nobody there', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = () => new Promise((resolve) => setTimeout(() => resolve(reading(100, 100)), 3000));
  const { check } = setUp({ usage: slow });
  const turns = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const refusal = check.refusal(requestOf());
  await turns();
  t.mock.timers.tick(1500);
  assert.equal(await refusal, null);
  const asked = check.check(requestOf());
  await turns();
  t.mock.timers.tick(3000);
  assert.equal((await asked).ok, false);
});
