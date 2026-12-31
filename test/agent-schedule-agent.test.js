// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a scheduled task runs as (schedules/agent.ts): what is approved with it, the limit it keeps and what the
// task shows of it; and the limit a session puts on a task (schedules/agent-limit.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const src = (name) => require(paths.file(`src/main/${name}`));
const { onScheduleAgent, agentColumns, agentCliOf, keptLimit, agentFields } = src('schedules/agent.ts');
const { holdScheduleLimit } = src('schedules/agent-limit.ts');

const profile = (more = {}) => ({ name: 'Scout', cli: 'codex', status: 'active', approved: true, permissions: {}, ...more });
const known = (profiles) => onScheduleAgent((id) => profiles[id] ?? null);

test('before anyone says who the agents are there are none', () => {
  assert.equal(agentCliOf('a'), null);
  assert.deepEqual(agentColumns('a'), { error: 'This agent was deleted. Choose another one.' });
});

test('saving an agent approves it with the permissions it has then, and the limit of who asked', () => {
  known({ a: profile({ permissions: { codexSandbox: 'read-only' } }) });
  const { columns } = agentColumns('a', ['read']);
  assert.equal(columns.agentProfileId, 'a');
  assert.deepEqual(JSON.parse(columns.agentApproval), { by: 'user', permissions: { codexSandbox: 'read-only' }, toolLimit: ['read'] });
  assert.equal(agentCliOf('a'), 'codex');
  assert.equal(agentCliOf(null), null);
});

test('no agent takes both columns away, and an agent that cannot run is refused', () => {
  known({ old: profile({ status: 'archived' }), wait: profile({ approved: false }) });
  for (const given of [undefined, null, '']) assert.deepEqual(agentColumns(given), { columns: { agentProfileId: null, agentApproval: null } });
  assert.match(agentColumns('old').error, /is archived\. Restore it first\.$/);
  assert.match(agentColumns('wait').error, /waits for your approval/);
  assert.match(agentColumns(7).error, /was deleted/);
  assert.match(agentColumns('none').error, /was deleted/);
});

const approvalOf = (more = {}) => JSON.stringify({ by: 'user', permissions: {}, toolLimit: ['read'], ...more });
const row = (more = {}) => ({ prompt: 'Do it.', agentProfileId: 'a', agentApproval: approvalOf(), ...more });

test('the limit a session put on a task stays while the task keeps its agent and its prompt', () => {
  assert.deepEqual(keptLimit(row(), { agentProfileId: 'a' }), ['read']);
  assert.deepEqual(keptLimit(row(), { agentProfileId: 'a', prompt: '  Do it.  ' }), ['read']);
  assert.equal(keptLimit(row(), { agentProfileId: 'b' }), null);
  assert.equal(keptLimit(row(), { agentProfileId: 'a', prompt: 'Other.' }), null);
  assert.equal(keptLimit(row({ agentApproval: null }), { agentProfileId: 'a' }), null);
  assert.equal(keptLimit({ prompt: 'Do it.' }, {}), null);
});

test('a task shows its agent, and says when the prompt is a session’s or the agent may do more today', () => {
  known({ a: profile({ permissions: { codexSandbox: 'danger-full-access' } }), same: profile({ permissions: { codexSandbox: 'read-only' } }) });
  const narrow = approvalOf({ permissions: { codexSandbox: 'read-only' } });
  assert.deepEqual(agentFields({}, true), {});
  assert.deepEqual(agentFields({ agentProfileId: 'a', agentApproval: narrow }, false), { agentProfileId: 'a', agentName: 'Scout', agentNote: 'wider' });
  assert.equal(agentFields({ agentProfileId: 'a', agentApproval: narrow }, true).agentNote, 'session');
  assert.equal(agentFields({ agentProfileId: 'same', agentApproval: narrow }, false).agentNote, undefined);
  assert.equal(agentFields({ agentProfileId: 'a' }, false).agentNote, undefined);
  assert.deepEqual(agentFields({ agentProfileId: 'gone', agentApproval: narrow }, false), { agentProfileId: 'gone', agentName: null });
});

test('a limit is put only on a task with an agent’s approval, and narrows the one there', () => {
  const database = memoryDatabase();
  database.exec('CREATE TABLE schedules (id TEXT, prompt TEXT, agentApproval TEXT)');
  const put = database.prepare('INSERT INTO schedules VALUES (?, ?, ?)');
  put.run('open', 'p', approvalOf({ toolLimit: null }));
  put.run('bad', 'p', 'not json');
  holdScheduleLimit(database, 'open', ['plan', 'read']);
  holdScheduleLimit(database, 'bad', ['read']);
  const of = (id) => database.prepare('SELECT agentApproval FROM schedules WHERE id = ?').get(id).agentApproval;
  assert.deepEqual(JSON.parse(of('open')).toolLimit, ['read', 'plan']);
  assert.equal(of('bad'), 'not json');
});
