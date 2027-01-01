// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge queue asks of the reviews and roles of a project (agents/quality/hooks.ts): a commit with no review is
// not sent, the fixer is the project's fixer agent, and one that would start by itself waits for quota.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ownGitConfig } = require('../testing/merge-queue-repo');
const { fixerWorld } = require('../testing/merge-queue-fixers');
const { head } = require('../testing/merge-queue-sessions');
const paths = require('../testing/paths');

const { connectQuality } = require(paths.file('src/main/agents/quality/hooks.ts'));
const { quotaReserve } = require(paths.file('src/main/agents/quota-reserve.ts'));

ownGitConfig();

const nobody = { landingRefusal: async () => null, projectAgent: () => null };

test('land refuses a commit a rule of the project has not seen, and sends nothing', async () => {
  const w = fixerWorld();
  const asked = [];
  connectQuality({
    ...nobody,
    landingRefusal: async (request) => {
      asked.push(request);
      return 'No pass yet.';
    },
  });
  w.work(w.one, 'b.txt');
  const answer = await w.call('s1', 'land');
  assert.deepEqual([answer.ok, answer.error], [false, 'No pass yet.']);
  assert.deepEqual(asked, [{ projectId: 'p', folder: w.one, commit: head(w.one), target: 'main' }]);
  assert.equal(w.engine.entries.length, 0);
  connectQuality(nobody);
  assert.equal((await w.call('s1', 'land')).ok, true);
});

test('the fixer is the project’s fixer agent, on its CLI', async () => {
  const asked = [];
  connectQuality({
    ...nobody,
    projectAgent: (projectId, role) => {
      asked.push([projectId, role]);
      return { id: 'agent-fix', cli: 'codex' };
    },
  });
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  await w.fixers.start('p', id);
  const [{ request }] = w.sessions.launched;
  assert.deepEqual([request.runtime, request.options.agentProfileId, request.options.agentHow], ['codex', 'agent-fix', 'started']);
  assert.ok(asked.every(([projectId, role]) => projectId === 'p' && role === 'fixer'));
});

test('with no fixer agent the fixer starts as before', async () => {
  connectQuality(nobody);
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  await w.fixers.start('p', id);
  const [{ request }] = w.sessions.launched;
  assert.equal(request.runtime, 'claude');
  assert.ok(!('agentProfileId' in request.options));
});

test('a fixer that would start by itself waits for quota and says so once, one the user starts does not', async (t) => {
  connectQuality({ ...nobody, projectAgent: () => ({ id: 'agent-fix', cli: 'codex' }) });
  const asked = [];
  t.mock.method(quotaReserve, 'holdStart', async (start) => {
    asked.push(start);
    return 'Quota reserve: 90% is used.';
  });
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.fixers.setAuto('p', true);
  await w.look();
  await w.look();
  assert.equal(w.sessions.launched.length, 0);
  assert.deepEqual(asked[0], { cli: 'codex', projectId: 'p', agentId: 'agent-fix' });
  assert.equal(w.sessions.notices.length, 1);
  assert.equal(w.sessions.notices[0].title, 'A fixer waits for quota');
  assert.match(w.sessions.notices[0].body, /Quota reserve: 90% is used\./);
  await w.fixers.start('p', id);
  assert.equal(w.sessions.launched.length, 1);
});
