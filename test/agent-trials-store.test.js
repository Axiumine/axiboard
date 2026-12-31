// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the trials keep, and the results by version of the instructions (src/main/agents/trials/store.ts, schema.ts,
// results.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { src } = require('./helpers/agent-trials-world');

const { TrialStore } = src('agents/trials/store.ts');
const { createTrialTables, forgetTrials, TRIALS_OF_PROJECT } = src('agents/trials/schema.ts');
const { versionResults } = src('agents/trials/results.ts');
const { createAgentTables } = src('agents/schema.ts');
const { ActivityStore } = src('activity/store.ts');
const { SessionPullRequests } = src('session-pull-requests.ts');

function stored() {
  const database = memoryDatabase();
  createTrialTables(database);
  return { database, store: new TrialStore(database) };
}

const head = (n, more = {}) => ({ id: `r${n}`, profileId: 'a1', state: 'done', startedAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`, ...more });
const count = (database, table) => database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('the ten latest runs of each kind are kept, and the results of the others go with them', () => {
  const { database, store } = stored();
  store.saveRun('calibration', head(0, { id: 'cal' }));
  store.addResult(head(0, { id: 'cal' }), 'p1', { commit: 'c' });
  for (let n = 1; n <= 12; n += 1) {
    store.saveRun('trials', head(n));
    store.addResult(head(n), 'p1', { caseId: `c${n}` });
  }
  assert.equal(count(database, 'agent_trial_runs'), 11);
  assert.equal(count(database, 'agent_trial_results'), 11);
  assert.equal(store.latestRun('a1').id, 'r12');
  assert.deepEqual(store.latestRun('a1').results, [{ caseId: 'c12' }]);
  assert.deepEqual(store.latestCalibration('a1').rows, [{ commit: 'c' }]);
  assert.equal(store.latestRun('other'), null);
  assert.equal(store.latestCalibration('other'), null);
});

test('a run that was going when the app closed is failed, of both kinds, and an ended one stays', () => {
  const { store } = stored();
  store.saveRun('trials', head(1, { state: 'running' }));
  store.saveRun('calibration', head(2, { state: 'running' }));
  store.saveRun('trials', head(0, { id: 'old' }));
  store.failInterrupted();
  assert.deepEqual([store.latestRun('a1').state, store.latestRun('a1').error], ['failed', 'Axiboard closed while it ran.']);
  assert.equal(store.latestCalibration('a1').state, 'failed');
});

test('a deleted agent leaves no case, run, result or proposal, and another keeps its own', () => {
  const { database, store } = stored();
  for (const profileId of ['a1', 'a2']) {
    store.saveCase({ id: `case-${profileId}`, profileId, projectId: 'p1', createdAt: 'x' });
    store.saveRun('trials', head(1, { id: `run-${profileId}`, profileId }));
    store.addResult({ id: `run-${profileId}`, profileId }, 'p1', {});
    store.saveProposal({ profileId, instructions: 'i', by: 'user', sourceSessionId: null, at: 'now' });
  }
  forgetTrials(database, 'a1');
  for (const table of ['agent_trial_cases', 'agent_trial_runs', 'agent_trial_results', 'agent_instruction_proposals']) assert.equal(count(database, table), 1, table);
  assert.equal(store.caseOf('case-a1'), null);
  assert.equal(store.proposal('a1'), null);
  assert.equal(store.proposal('a2').instructions, 'i');
  for (const table of TRIALS_OF_PROJECT) assert.equal(database.prepare(`SELECT projectId FROM ${table}`).get().projectId, 'p1', table);
});

test('the results count each version’s sessions, files, pull requests and cost, the newest version first', () => {
  const database = memoryDatabase();
  createAgentTables(database);
  // The tables the app makes at its start, by their own owners.
  assert.ok([new ActivityStore(database), new SessionPullRequests(database)].every(Boolean));
  const link = (sessionId, revision, profileId = 'a1') => database.prepare("INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, startedAt) VALUES (?, ?, 'n', ?, 'new', 'x')").run(sessionId, profileId, revision);
  const action = (sessionId, tool, target) => database.prepare("INSERT INTO activity_actions (fileId, sessionId, callId, at, tool, target) VALUES (1, ?, 'c', 'x', ?, ?)").run(sessionId, tool, target);
  const pull = (sessionId, url, state, isRemoved = 0) => {
    database.prepare("INSERT INTO session_pull_requests (sessionId, url, linkedAt, isRemoved) VALUES (?, ?, 'x', ?)").run(sessionId, url, isRemoved);
    database.prepare("INSERT OR IGNORE INTO session_pull_request_states (url, state, title, isDraft, readAt) VALUES (?, ?, 't', 0, 0)").run(url, state);
  };
  const usage = (fileId, sessionId, costUsd) => database.prepare("INSERT INTO activity_usage VALUES (?, ?, 'm', 'd', 0, 0, 0, 0, 1, ?)").run(fileId, sessionId, costUsd);
  link('s1', 1);
  link('s2', 1);
  link('s3', 2);
  link('other', 9, 'a2');
  action('s1', 'Edit', 'a.js');
  action('s2', 'Write', 'a.js');
  action('s2', 'apply_patch', 'b.js');
  action('s2', 'Read', 'c.js');
  pull('s1', 'u1', 'MERGED');
  pull('s2', 'u1', 'MERGED');
  pull('s2', 'u2', 'CLOSED');
  pull('s2', 'u3', 'MERGED', 1);
  usage(1, 's1', 1.5);
  usage(2, 's2', 0.5);
  usage(3, 's2', null);
  assert.deepEqual(versionResults(database, 'a1'), [
    { revision: 2, sessions: 1, files: 0, merged: 0, closed: 0, cost: null, unpriced: false },
    { revision: 1, sessions: 2, files: 2, merged: 1, closed: 1, cost: 2, unpriced: true },
  ]);
  assert.deepEqual(versionResults(database, 'none'), []);
});
