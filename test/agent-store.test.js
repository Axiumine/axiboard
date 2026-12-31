// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The store of the agent profiles (src/main/agents): profiles, revisions, the links of the sessions, the default
// agents, and what goes with an agent or a project. On Node's own SQLite (testing/memory-sqlite.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { AgentStore, KEPT_REVISIONS } = require(paths.file('src/main/agents/store.ts'));
const { SESSIONS_PAGE } = require(paths.file('src/main/agents/links.ts'));
const { forgetAgentProject } = require(paths.file('src/main/agents/schema.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const plain = (value) => JSON.parse(JSON.stringify(value));
const profile = (id, more = {}) => ({
  id,
  slug: id,
  name: id.toUpperCase(),
  role: '',
  instructions: 'one',
  revision: 1,
  cli: 'claude',
  model: '',
  effort: '',
  claudeConfigDir: '',
  permissions: { permissionMode: 'plan' },
  toolGroups: null,
  callable: true,
  proposes: false,
  icon: 'sparkle',
  color: 'indigo',
  status: 'active',
  sortOrder: 0,
  origin: 'user',
  approved: true,
  createdAt: id,
  updatedAt: 'now',
  ...more,
});
const link = (sessionId, more = {}) => ({
  sessionId,
  profileId: 'a',
  profileName: 'A',
  revision: 1,
  how: 'started',
  fromSessionId: null,
  projectId: 'p1',
  choices: { cli: 'claude', model: 'opus', effort: '', permissions: {} },
  toolLimit: ['read'],
  startedAt: sessionId,
  ...more,
});

function setup() {
  const db = memoryDatabase();
  createScheduleTables(db);
  const store = new AgentStore(db);
  const count = (table, where = '1') => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get().n;
  const schedule = (id, agentProfileId, enabled = 1) => db.prepare('INSERT INTO schedules (id, name, prompt, every, enabled, created, agentProfileId) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, id, 'p', 'day', enabled, 'c', agentProfileId);
  const know = (profileId, id, state = 'active', sourceSessionId = null) => {
    db.prepare('INSERT INTO agent_profile_memory (id, profileId, kind, text, state, "by", sourceSessionId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, profileId, 'fact', id, state, 'user', sourceSessionId, 'c', 'c');
  };
  const skill = (profileId, id, proposal = null, approvedHash = 'h') => {
    db.prepare('INSERT INTO agent_profile_skills (id, profileId, name, description, body, proposal, approvedHash, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, profileId, id, 'd', 'b', proposal, approvedHash, 'c', 'c');
  };
  const action = (profileId, id) => {
    db.prepare('INSERT INTO agent_profile_actions (id, profileId, name, prompt, opens) VALUES (?, ?, ?, ?, ?)').run(id, profileId, id, 'p', 'ask');
  };
  return { db, store, count, schedule, know, skill, action };
}

test('a profile is written and read as it was, in the user’s order', () => {
  const { store } = setup();
  const a = profile('a');
  const b = profile('b', { sortOrder: 1, toolGroups: ['read', 'plan'], callable: false, proposes: true, approved: false });
  store.insert(b, 'template');
  store.insert(a, 'user');
  assert.deepEqual(plain(store.list()), [a, b]);
  assert.deepEqual(plain(store.get('b')), b);
  assert.equal(store.get('none'), null);
  store.setOrder(['b', 'a']);
  assert.deepEqual(
    store.list().map((one) => one.id),
    ['b', 'a'],
  );
});

test('a save makes a revision only when it is asked, and the last ones are kept', () => {
  const { store } = setup();
  const a = profile('a');
  store.insert(a, 'user');
  store.save({ ...a, name: 'Other' });
  assert.equal(store.get('a').name, 'Other');
  assert.deepEqual(plain(store.revisions('a')), [{ revision: 1, instructions: 'one', at: 'now', by: 'user' }]);
  for (let revision = 2; revision <= KEPT_REVISIONS + 2; revision += 1) store.save({ ...a, revision, instructions: `v${revision}` }, 'user');
  const revisions = store.revisions('a');
  assert.equal(revisions.length, KEPT_REVISIONS);
  assert.equal(revisions[0].revision, KEPT_REVISIONS + 2);
  assert.equal(revisions.at(-1).revision, 3);
});

test('a session keeps its first link; a fork copies it, a change of id moves it', () => {
  const { store, know, db } = setup();
  const { links } = store;
  assert.equal(links.linkSession(link('s1')), true);
  assert.equal(links.linkSession(link('s1', { profileId: 'other' })), false);
  assert.deepEqual(plain(links.linkOf('s1')), link('s1'));
  assert.equal(links.linkOf('none'), null);

  assert.equal(links.copyLink('s1', 's2'), true);
  assert.equal(links.copyLink('none', 's3'), false);
  assert.deepEqual(plain(links.linkOf('s2')), link('s2', { startedAt: links.linkOf('s2').startedAt }));

  know('a', 'm', 'active', 's2');
  assert.equal(links.moveLink('s2', 's2'), false);
  assert.equal(links.moveLink('none', 's3'), false);
  assert.equal(links.moveLink('s2', 's3'), true);
  assert.equal(links.linkOf('s2'), null);
  assert.equal(links.linkOf('s3').profileId, 'a');
  assert.equal(db.prepare('SELECT sourceSessionId AS s FROM agent_profile_memory').get().s, 's3');

  links.linkSession(link('t', { profileId: 'b', choices: null, toolLimit: null }));
  assert.equal(links.moveLink('s3', 't'), true);
  assert.equal(links.linkOf('t').profileId, 'b', 'the one that was there stays');
  assert.equal(links.linkOf('s3'), null);
});

test('the sessions of an agent come in pages, the latest first', () => {
  const { store } = setup();
  for (let i = 0; i < SESSIONS_PAGE + 2; i += 1) store.links.linkSession(link(`s${String(i).padStart(3, '0')}`));
  const first = store.links.sessionsOf('a', 0);
  assert.equal(first.total, SESSIONS_PAGE + 2);
  assert.equal(first.rows.length, SESSIONS_PAGE);
  assert.equal(first.rows[0].sessionId, `s0${SESSIONS_PAGE + 1}`);
  assert.equal(store.links.sessionsOf('a', SESSIONS_PAGE).rows.length, 2);
  assert.deepEqual(plain(store.links.sessionsOf('none', 0)), { rows: [], total: 0 });
  assert.deepEqual([...store.links.counts()], [['a', SESSIONS_PAGE + 2]]);
});

test('the default agents of a project and of its tracks', () => {
  const { store } = setup();
  const { defaults } = store;
  defaults.set({ scope: 'project', scopeId: 'p1', projectId: 'p1' }, 'a');
  defaults.set({ scope: 'track', scopeId: 't1', projectId: 'p1' }, 'b');
  defaults.set({ scope: 'project', scopeId: 'p1', projectId: 'p1' }, 'b');
  assert.deepEqual(plain(defaults.of('p1')), { project: 'b', tracks: { t1: 'b' } });
  defaults.set({ scope: 'project', scopeId: 'p1', projectId: 'p1' }, null);
  assert.deepEqual(plain(defaults.of('p1')), { project: null, tracks: { t1: 'b' } });
  assert.deepEqual(plain(defaults.of('p2')), { project: null, tracks: {} });
});

test('what an agent knows is counted', () => {
  const { store, know, skill, action } = setup();
  know('a', 'm1');
  know('a', 'm2', 'proposed');
  skill('a', 'k1', '{}');
  skill('a', 'k2');
  skill('a', 'waiting', null, ''); // not approved yet: not one of its skills
  action('a', 'x');
  know('b', 'm3');
  assert.deepEqual(plain(store.knowledgeCounts().get('a')), { memory: 1, proposals: 2, skills: 2, actions: 1 });
  assert.deepEqual(plain(store.knowledgeCounts().get('b')), { memory: 1, proposals: 0, skills: 0, actions: 0 });
});

test('a deleted agent leaves its name on its sessions and its tasks paused', () => {
  const { db, store, count, schedule, know, skill, action } = setup();
  for (const id of ['a', 'b']) {
    store.insert(profile(id), 'user');
    store.links.linkSession(link(`s-${id}`, { profileId: id }));
    store.defaults.set({ scope: 'project', scopeId: `p-${id}`, projectId: `p-${id}` }, id);
    know(id, `m-${id}`);
    skill(id, `k-${id}`);
    action(id, `x-${id}`);
    schedule(`on-${id}`, id);
  }
  schedule('off', 'a', 0);
  schedule('plain', null);
  assert.deepEqual([...store.scheduled()].sort(), ['a', 'b']);
  assert.equal(store.delete('a'), 1);
  assert.equal(store.get('a'), null);
  for (const table of ['agent_profile_revisions', 'agent_profile_memory', 'agent_profile_skills', 'agent_profile_actions', 'agent_profile_defaults']) {
    assert.equal(count(table, "profileId = 'a'"), 0, table);
    assert.equal(count(table, "profileId = 'b'"), 1, table);
  }
  assert.deepEqual(plain(store.links.linkOf('s-a')), link('s-a', { choices: null }));
  assert.notEqual(store.links.linkOf('s-b').choices, null);
  assert.deepEqual(
    db
      .prepare('SELECT id FROM schedules WHERE enabled = 1 ORDER BY id')
      .all()
      .map((row) => row.id),
    ['on-b', 'plain'],
  );
});

test('a deleted project takes its memory, links and defaults, on a database with no agent yet too', () => {
  const bare = memoryDatabase();
  forgetAgentProject(bare, 'p1');
  const { db, store, count, know } = setup();
  know('a', 'everywhere');
  store.links.linkSession(link('s1'));
  store.links.linkSession(link('s2', { projectId: 'p2' }));
  store.defaults.set({ scope: 'project', scopeId: 'p1', projectId: 'p1' }, 'a');
  forgetAgentProject(db, 'p1');
  assert.equal(count('agent_profile_sessions'), 1);
  assert.equal(count('agent_profile_defaults'), 0);
  assert.equal(count('agent_profile_memory'), 1);
});
