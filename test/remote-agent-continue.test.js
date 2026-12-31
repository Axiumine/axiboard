// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A paired device and the agent of a session: going on in another CLI keeps the agent unless the device names another
// (src/main/remote-handoff.ts), and the settings of a scheduled task can be asked for an agent (remote-api.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('src/main/remote-api.ts'));
const { offerContinuation } = require(srcPaths.file('src/main/remote-handoff.ts'));

const asked = [];
const api = createRemoteApi({
  getHandler: (channel) => ({
    fn: (_event, ...args) => {
      asked.push([channel, ...args]);
      return 'done';
    },
  }),
});

test('a session of an agent goes on with it, unless the device names one of its own', async () => {
  const launched = [];
  offerContinuation({
    plan: async () => ({ projectPath: '/code/a', head: 'Read the old one.', agentProfileId: 'writer' }),
    write: async () => ({ path: '/x/copy.md' }),
    launch: async (spec) => {
      launched.push(spec.options);
      return { sessionId: 'new' };
    },
  });
  for (const options of [{}, { agentProfileId: 'reviewer' }]) {
    await api.call('continue-session', ['s1', { runtime: 'codex', options, instructions: 'Finish it.' }], null);
  }
  assert.deepEqual(
    launched.map(({ agentProfileId, worktree }) => [agentProfileId, worktree]),
    [
      ['writer', false],
      ['reviewer', false],
    ],
  );
});

test('the settings of a task are asked for an agent, by a short id and nothing else', async () => {
  const context = { projectId: 'p1', agentProfileId: 'writer' };
  assert.equal((await api.call('get-schedule-context', [context], null)).result, 'done');
  assert.deepEqual(asked, [['get-schedule-context', context]]);
  for (const wrong of [{ agentProfileId: 7 }, { agentProfileId: 'x'.repeat(201) }, { agent: 'writer' }]) {
    assert.match((await api.call('get-schedule-context', [wrong], null)).error, /Wrong parameter/);
  }
  assert.equal(asked.length, 1);
});
