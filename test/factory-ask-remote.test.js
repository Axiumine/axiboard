// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask the factory and the phone line up: every action the engine offers as a proposal, even at the largest size, is one a
// paired phone is allowed to send (src/main/remote-factory.ts), and what the phone may send reaches the engine as it is.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { createRig } = require('../testing/factory-engine-rig');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { bindRemoteFactory } = require(srcPaths.file('remote-factory'));
const { ACTION_LIMITS } = require(srcPaths.file('src/common/factory/action-limits'));
const { isAction } = require(srcPaths.file('remote-factory-checks'));

const reply = (proposal) => ({ ok: true, structured: { answer: 'Fine.', proposal: { label: 'Do it', ...proposal } }, costUsd: 0, sessionId: null, denials: [], durationMs: 1, error: null, timedOut: false, cancelled: false });

const KEYS = Array.from({ length: ACTION_LIMITS.keys }, (_, i) => `todo:${String(i).padStart(2, '0')}${'k'.repeat(ACTION_LIMITS.key - 7)}`);

/** Every kind of proposal the engine can offer, each with the job it needs. */
const SCENARIOS = [
  ['answer', { op: 'job', jobId: '001-job', action: 'answer', text: 'a'.repeat(ACTION_LIMITS.text) }, { stage: 'needs-info', question: 'q' }],
  ['feedback', { op: 'job', jobId: '001-job', action: 'feedback', text: 'f'.repeat(ACTION_LIMITS.text) }, { stage: 'needs-human', humanReason: 'gate', question: 'q', worktree: '/wt', branch: 'b', round: 1 }],
  ['approve-spec', { op: 'job', jobId: '001-job', action: 'approve-spec' }, { stage: 'needs-human', humanReason: 'spec-review', question: 'q' }],
  ['retry', { op: 'job', jobId: '001-job', action: 'retry' }, { stage: 'needs-human', humanReason: 'error', question: 'q', resumeStage: 'build' }],
  ['reject', { op: 'job', jobId: '001-job', action: 'reject', text: 'r'.repeat(ACTION_LIMITS.reason) }, { stage: 'needs-human', humanReason: 'gate', question: 'q' }],
  ['reject with no reason', { op: 'job', jobId: '001-job', action: 'reject' }, { stage: 'needs-human', humanReason: 'gate', question: 'q' }],
  ['stop', { op: 'job', jobId: '001-job', action: 'stop' }, { stage: 'build', round: 1 }],
  ['enqueue', { op: 'enqueue', keys: KEYS }, {}],
  ['pause', { op: 'pause' }, {}],
  ['stop-all', { op: 'stop-all' }, {}],
];

/** What the engine offers for a proposal of the judge; `asked` collects what the judge was asked. */
async function offered(proposal, job, asked = []) {
  const h = createRig({
    runAgent: async (...args) => {
      asked.push(args);
      return reply(proposal);
    },
  });
  h.enable();
  for (const key of KEYS) h.item(key);
  h.job(job);
  const answer = await h.engine.ask(h.P, 'do it');
  h.cleanup();
  return answer;
}

test('every proposal the factory can offer is an action a paired phone may send, and reaches the engine as it is', async (t) => {
  const calls = [];
  const engine = {
    state: () => ({ jobs: [], settings: { level: 'pr' } }),
    enqueue: async (...args) => {
      calls.push(['enqueue', ...args]);
      return { ok: true };
    },
    act: async (...args) => {
      calls.push(['act', ...args]);
      return { ok: true };
    },
    pause: (...args) => {
      calls.push(['pause', ...args]);
    },
    stopAll: (...args) => {
      calls.push(['stopAll', ...args]);
    },
    setMark: () => undefined,
  };
  t.after(bindRemoteFactory({ engine, projectIds: () => ['p1'] }));
  const api = createRemoteApi({ getHandler: () => null });
  for (const [name, proposal, job] of SCENARIOS) {
    const { proposal: made } = await offered(proposal, job);
    assert.ok(made, `${name}: the factory offers it`);
    calls.length = 0;
    const sent = await api.call('factory-action', ['p1', made.action]);
    assert.equal(sent.error, undefined, `${name}: the phone may send it`);
    assert.equal(calls.length, 1, name);
  }
});

test("the proposal that reaches the phone carries the description the engine wrote, which the phone shows and confirms in place of the judge's label", async (t) => {
  const h = createRig({ runAgent: async () => reply({ label: 'Pause', op: 'job', jobId: '001-job', action: 'reject' }) });
  h.enable();
  h.job({ stage: 'needs-human', humanReason: 'gate', question: 'q' });
  t.after(() => h.cleanup());
  const engine = { state: () => ({ jobs: [], settings: { level: 'pr' } }) };
  t.after(bindRemoteFactory({ engine, projectIds: () => ['p1'] }));
  const api = createRemoteApi({ getHandler: (channel) => (channel === 'ask-factory' ? { fn: (event, projectId, text) => h.engine.ask(projectId, text) } : null) });
  const answer = await api.call('ask-factory', ['p1', 'What now?']);
  assert.equal(answer.error, undefined);
  const { proposal } = answer.result;
  assert.equal(proposal.label, 'Pause', "the judge's label is only a label");
  assert.match(proposal.description, /Reject/i, 'the engine says what the action does');
  assert.deepEqual([proposal.action.op, proposal.action.jobId], ['job', '001-job']);
});

test("every action the judge may propose, by the schema it is given, is one the scenarios above offer, and each one the engine makes passes the phone's check", async () => {
  const asked = [];
  await offered({ op: 'pause' }, {}, asked);
  const { properties } = JSON.parse(asked[0][1].jsonSchema).properties.proposal.anyOf[1];
  const covered = SCENARIOS.map(([, proposal]) => [proposal.op, proposal.action].filter(Boolean).join(':'));
  const possible = properties.op.enum.flatMap((op) => (op === 'job' ? properties.action.enum.map((action) => `job:${action}`) : [op]));
  assert.deepEqual(
    [...new Set(possible)].filter((name) => !covered.includes(name)),
    [],
    'a kind of proposal no scenario offers',
  );
  assert.equal(possible.length, 9);
  for (const [name, proposal, job] of SCENARIOS) {
    const { proposal: made } = await offered(proposal, job);
    assert.equal(isAction(made.action), true, name);
    // The description is the engine's, and the action is what it will run: nothing the judge added rides along.
    assert.deepEqual(
      Object.keys(made.action).filter((key) => !['op', 'jobId', 'action', 'text', 'keys', 'level', 'on', 'stage'].includes(key)),
      [],
      name,
    );
  }
});
