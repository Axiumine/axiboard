// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the database keeps of the agents (src/main/agents/schema.ts, store.ts, defaults.ts): the columns a table got
// later, what goes with a deleted agent or project, and what stays.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { profilesWorld } = require('../testing/agent-profiles-world');

const { createAgentTables, forgetAgentProject } = require(paths.file('src/main/agents/schema.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const columns = (db, table) =>
  db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((column) => column.name);
const count = (db, table, where = '1') => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get().n;

test('a memory table made before repositories gets its new columns, and keeps its rows', () => {
  const db = memoryDatabase();
  db.exec('CREATE TABLE agent_profile_memory (id TEXT PRIMARY KEY, profileId TEXT NOT NULL, projectId TEXT, kind TEXT, text TEXT, state TEXT, replaces TEXT, removes INTEGER, pinned INTEGER, "by" TEXT, sourceSessionId TEXT, evidence TEXT, stale INTEGER, createdAt TEXT, updatedAt TEXT)');
  db.prepare("INSERT INTO agent_profile_memory (id, profileId, text) VALUES ('m', 'a', 'kept')").run();
  createAgentTables(db);
  createAgentTables(db);
  assert.deepEqual(columns(db, 'agent_profile_memory').slice(-3), ['repository', 'staleReason', 'ignored']);
  assert.deepEqual({ ...db.prepare('SELECT text, repository, staleReason, ignored FROM agent_profile_memory').get() }, { text: 'kept', repository: null, staleReason: '', ignored: '[]' });
});

test('a schedules table of an older version gets the agent of a task and what was approved for it', () => {
  const db = memoryDatabase();
  db.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, name TEXT, projectId TEXT, prompt TEXT, every TEXT, enabled INTEGER, created TEXT)');
  createScheduleTables(db);
  for (const column of ['agentProfileId', 'agentApproval']) assert.ok(columns(db, 'schedules').includes(column), column);
  createScheduleTables(db);
});

test('a deleted agent takes its trials, its rules, its roles and its weekly limit; its queue is cancelled', () => {
  const { agents, database: db } = profilesWorld();
  const gone = agents.create({ name: 'Gone' }).id;
  const kept = agents.create({ name: 'Kept' }).id;
  for (const id of [gone, kept]) {
    db.prepare("INSERT INTO agent_trial_cases (id, profileId, projectId, data, createdAt) VALUES (?, ?, 'p1', '{}', 'c')").run(`case-${id}`, id);
    db.prepare("INSERT INTO agent_instruction_proposals (profileId, instructions, \"by\", at) VALUES (?, 'i', 'session', 'c')").run(id);
    db.prepare("INSERT INTO agent_review_rules (projectId, pattern, profileId) VALUES ('p1', '*', ?)").run(id);
    db.prepare("INSERT INTO agent_project_roles (projectId, role, profileId) VALUES ('p1', ?, ?)").run(id, id);
    db.prepare('INSERT INTO agent_profile_limits (profileId, weeklyTokens) VALUES (?, 5)').run(id);
    for (const status of ['queued', 'done']) db.prepare("INSERT INTO agent_night_items (id, batchId, projectId, source, text, entryId, profileId, startAt, until, parallel, status) VALUES (?, 'b', 'p1', 's', 't', 'e', ?, 0, 0, 1, ?)").run(`${status}-${id}`, id, status);
  }
  agents.remove(gone);
  for (const table of ['agent_trial_cases', 'agent_instruction_proposals', 'agent_review_rules', 'agent_project_roles', 'agent_profile_limits']) {
    assert.equal(count(db, table, `profileId = '${gone}'`), 0, table);
    assert.equal(count(db, table, `profileId = '${kept}'`), 1, table);
  }
  assert.equal(db.prepare('SELECT status FROM agent_night_items WHERE id = ?').get(`queued-${gone}`).status, 'cancelled');
  assert.equal(db.prepare('SELECT status FROM agent_night_items WHERE id = ?').get(`done-${gone}`).status, 'done');
  assert.equal(db.prepare('SELECT status FROM agent_night_items WHERE id = ?').get(`queued-${kept}`).status, 'queued');
});

test('a deleted project takes the calibrations made on its repositories, which name it inside', () => {
  const db = memoryDatabase();
  createAgentTables(db);
  const run = db.prepare("INSERT INTO agent_trial_runs (id, profileId, kind, state, data, startedAt) VALUES (?, 'a', ?, 'done', ?, 'c')");
  run.run('gone', 'calibration', JSON.stringify({ projectId: 'p1', folder: '/tmp/fernwood-shop' }));
  run.run('other', 'calibration', JSON.stringify({ projectId: 'p2', folder: '/tmp/tidewater-api' }));
  run.run('trials', 'trials', JSON.stringify({ cases: 1 }));
  forgetAgentProject(db, 'p1');
  assert.deepEqual(
    db
      .prepare('SELECT id FROM agent_trial_runs ORDER BY id')
      .all()
      .map((row) => row.id),
    ['other', 'trials'],
  );
});
