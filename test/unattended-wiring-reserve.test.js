// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/unattended-wiring.ts, what it gives the quota reserve and wait_until: the account a start would use, whether there
// is a usage to read at all, the agent's limit of the week, and what a session asks about files and usage.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { world, outside, folder, home, quotaReserve, waitTools } = require('./helpers/unattended-wiring-world');

const RESERVE = { reserveDay: 50, reserveNight: 50 };

function reserved(t, more = {}) {
  const h = world(t);
  h.settings.set('unattended', { ...RESERVE, ...more });
  return h;
}

const agentOf = (more) => ({ id: 'a', name: 'Fixer', cli: 'claude', claudeConfigDir: 'acc-agent', approved: true, status: 'active', ...more });

test("the usage read is of the account the start names, else the project's, else the agent's own", async (t) => {
  const h = reserved(t);
  h.profiles.a = agentOf();
  h.accounts.p = 'acc-project';
  // Each reading is kept a minute: each case has an account of its own.
  await quotaReserve.held('claude', 'p', { account: 'acc-named', agentId: 'a' });
  await quotaReserve.held('claude', 'p', { agentId: 'a' });
  await quotaReserve.held('claude', 'q', { agentId: 'a' });
  assert.deepEqual(
    outside.accountsRead.map((dir) => path.basename(dir)),
    ['acc-named', 'acc-project', 'acc-agent'],
  );
  h.profiles.a = agentOf({ claudeConfigDir: 'acc-other' });
  await quotaReserve.held('claude', null, { agentId: 'a', bySession: true });
  assert.equal(outside.accountsRead.length, 4);
  assert.equal(outside.accountsRead[3], undefined, "a session's work is not on the agent's account");
  await quotaReserve.held('claude', null, { agentId: 'gone' });
});

test('the reserve holds at its percent, by the settings of the moment', async (t) => {
  const h = reserved(t);
  outside.claudeUsage = { five_hour: { utilization: 70 } };
  assert.match(await quotaReserve.held('claude', 'p'), /70% of the 5-hour limit/);
  h.settings.set('unattended', {});
  assert.equal(await quotaReserve.held('claude', 'p'), null);
});

test('what has no usage to read never holds, even when unread usage should: OpenCode and keys paid by use', async (t) => {
  const h = reserved(t, { unread: 'hold' });
  assert.equal(await quotaReserve.held('opencode', 'p'), null);
  outside.codexMode = 'apikey';
  assert.equal(await quotaReserve.held('codex', 'p'), null);
  outside.claudeUsage = {};
  h.projects = [{ id: 'p', name: 'Fernwood Shop', root: folder() }];
  h.envFiles = [path.join(folder(), 'local.sh')];
  fs.writeFileSync(h.envFiles[0], 'ANTHROPIC_API_KEY=made-up\n');
  assert.equal(await quotaReserve.held('claude', 'p', { account: 'acc-key' }), null);
  assert.deepEqual(h.notices, []);
});

test('a subscription whose usage cannot be read is held, or starts with one warning', async (t) => {
  const h = reserved(t, { unread: 'hold' });
  outside.claudeUsage = {};
  fs.writeFileSync(path.join(home, 'own.json'), JSON.stringify({ oauthAccount: {} }));
  h.projects = [{ id: 'p', name: 'Fernwood Shop', root: folder() }];
  h.envFiles = new Error('not readable');
  assert.match(await quotaReserve.held('claude', 'p'), /could not be read/);
  assert.match(await quotaReserve.held('claude', 'nowhere'), /could not be read/, 'a project that is gone is judged from the home folder');
  outside.codexMode = 'chatgpt';
  assert.match(await quotaReserve.held('codex', 'p'), /could not be read/);
  h.settings.set('unattended', { ...RESERVE, unread: 'start' });
  assert.equal(await quotaReserve.held('codex', 'p'), null);
  assert.deepEqual(
    h.notices.map(([, notice]) => notice.title),
    ['Quota reserve'],
  );
});

test('an agent over its limit of the week is held, and one that is gone or has no limit is not', (t) => {
  const h = world(t);
  h.profiles.a = agentOf();
  h.db.prepare("INSERT INTO agent_profile_limits VALUES ('a', 10)").run();
  assert.equal(quotaReserve.agentHeld('a'), null);
  h.db.prepare("INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, startedAt) VALUES ('s', 'a', 'Fixer', 1, 'started', 'n')").run();
  h.db.prepare("INSERT INTO activity_usage VALUES ('s', '2027-01-04', 8, 2, 0, 0.1)").run();
  assert.match(quotaReserve.agentHeld('a'), /^Fixer has used 10 tokens this week/);
  assert.equal(quotaReserve.agentHeld('gone'), null);
});

test('wait_until is given the folder, project and current id of a session, and the stamp of a file', (t) => {
  const h = world(t);
  h.active.set('s', { projectId: 'p', projectPath: '/fern', runtime: 'codex' });
  h.ids.temp = 's';
  const { deps } = waitTools;
  assert.deepEqual([deps.folderOf('s'), deps.projectOf('s'), deps.currentId('temp')], ['/fern', 'p', 's']);
  assert.deepEqual([deps.folderOf('gone'), deps.projectOf('gone')], [null, null]);
  const file = path.join(folder(), 'out.log');
  assert.equal(deps.stampOf(file), '');
  fs.writeFileSync(file, 'abc');
  assert.match(deps.stampOf(file), /^3:/);
  assert.equal(deps.now(), Date.now());
});

test('wait_until says what the agent of a session used this week, and nothing for a session without one', (t) => {
  const h = world(t);
  assert.equal(waitTools.deps.usageOf('s'), null);
  h.links.s = { profileId: 'a', profileName: 'Fixer' };
  assert.deepEqual(waitTools.deps.usageOf('s'), { agent: 'Fixer', tokensThisWeek: 0, costUsdAtApiPrices: null, weeklyTokenLimit: null });
  h.db.prepare("INSERT INTO agent_profile_limits VALUES ('a', 500)").run();
  assert.equal(waitTools.deps.usageOf('s').weeklyTokenLimit, 500);
});

test('a session with no folder anywhere gives wait_until none', (t) => {
  const h = world(t);
  h.active.set('s', {});
  assert.deepEqual([waitTools.deps.folderOf('s'), waitTools.deps.projectOf('s')], [null, null]);
});
