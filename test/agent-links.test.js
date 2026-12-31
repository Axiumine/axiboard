// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agent each session is of (src/main/agents/links.ts), on Node's own SQLite.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { agentStore, NOW } = require('./helpers/agent-launch-rig');
const { AgentLinks, SESSIONS_PAGE, sessionAgents, goingOnAgent } = require(paths.file('src/main/agents/links.ts'));

const link = (sessionId, over = {}) => ({ sessionId, profileId: 'a', profileName: 'Agent a', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', choices: null, toolLimit: null, startedAt: NOW, ...over });

test('the first link of a session stays, and is read back as it was written', () => {
  const { store } = agentStore();
  const links = store.links;
  const written = link('s1', { choices: { cli: 'codex', model: 'm', effort: '', permissions: { codexSandbox: 'read-only' } }, toolLimit: ['read'] });
  assert.equal(links.linkSession(written), true);
  assert.equal(links.linkSession(link('s1', { profileId: 'b' })), false);
  assert.deepEqual(links.linkOf('s1'), written);
  assert.equal(links.linkOf('none'), null);
  links.narrow('s1', []);
  assert.deepEqual(links.linkOf('s1').toolLimit, []);
  links.narrow('s1', null);
  assert.equal(links.linkOf('s1').toolLimit, null);
});

test('a copy is of the same agent, a move takes the proposals along and keeps what the new id has', () => {
  const { store, database } = agentStore();
  const links = store.links;
  links.linkSession(link('s1'));
  assert.equal(links.copyLink('none', 's2'), false);
  assert.equal(links.copyLink('s1', 's2'), true);
  assert.equal(links.linkOf('s2').profileId, 'a');
  database.exec(`INSERT INTO agent_profile_memory (id, profileId, kind, text, state, "by", sourceSessionId, createdAt, updatedAt) VALUES ('m', 'a', 'fact', 't', 'proposed', 'agent', 's1', '', '')`);
  assert.equal(links.moveLink('s1', 's1'), false);
  assert.equal(links.moveLink('none', 's3'), false);
  assert.equal(links.moveLink('s1', 's3'), true);
  assert.equal(links.linkOf('s1'), null);
  assert.equal(database.prepare('SELECT sourceSessionId FROM agent_profile_memory').get().sourceSessionId, 's3');
  links.linkSession(link('t', { profileId: 'b' }));
  assert.equal(links.moveLink('t', 's3'), true);
  assert.equal(links.linkOf('s3').profileId, 'a');
  assert.equal(links.linkOf('t'), null);
});

test('an agent’s sessions come a page at a time, the latest first, and counted', () => {
  const { store } = agentStore();
  const links = store.links;
  for (let n = 0; n < SESSIONS_PAGE + 2; n += 1) links.linkSession(link(`s${String(n).padStart(3, '0')}`, { startedAt: new Date(Date.parse(NOW) + n * 1000).toISOString(), projectId: n % 2 ? 'p2' : 'p1' }));
  links.linkSession(link('other', { profileId: 'b' }));
  const first = links.sessionsOf('a', 0);
  assert.deepEqual([first.rows.length, first.total, first.rows[0].sessionId], [SESSIONS_PAGE, SESSIONS_PAGE + 2, 's051']);
  assert.deepEqual(
    links.sessionsOf('a', SESSIONS_PAGE).rows.map((row) => row.sessionId),
    ['s001', 's000'],
  );
  assert.equal(links.idsOf('a').length, SESSIONS_PAGE + 2);
  assert.equal(links.idsOf('a', 'p2').length, 26);
  assert.deepEqual([...links.counts()].sort(), [
    ['a', SESSIONS_PAGE + 2],
    ['b', 1],
  ]);
  assert.equal(new AgentLinks(agentStore().database).sessionsOf('a', 0).total, 0);
});

test('the lists name the agent of a session, by the name it had once it is deleted', () => {
  const { store, database, add } = agentStore();
  add('a', { name: 'Renamed' });
  store.links.linkSession(link('s1'));
  store.links.linkSession(link('s2', { profileId: 'gone', profileName: 'Old name' }));
  assert.deepEqual([...sessionAgents(database)].sort(), [
    ['s1', { agentId: 'a', agentName: 'Renamed' }],
    ['s2', { agentId: 'gone', agentName: 'Old name' }],
  ]);
  assert.equal(sessionAgents(undefined).size, 0);
});

test('a new session goes on with the agent of another only while it is active and approved', () => {
  const { store, database, add } = agentStore();
  add('a');
  add('old', { status: 'archived' });
  add('waiting', { approved: false });
  for (const id of ['a', 'old', 'waiting', 'gone']) store.links.linkSession(link(`s-${id}`, { profileId: id }));
  assert.equal(goingOnAgent(database, 's-a'), 'a');
  for (const id of ['s-old', 's-waiting', 's-gone', 'none']) assert.equal(goingOnAgent(database, id), null, id);
  assert.equal(goingOnAgent(undefined, 's-a'), null);
});

test('a deleted agent’s sessions keep their permissions and lose its model; without permissions they keep nothing', () => {
  const { store, add } = agentStore();
  add('a');
  store.links.linkSession(link('s1', { choices: { cli: 'claude', model: 'opus', effort: 'high', permissions: { permissionMode: 'plan' } }, toolLimit: ['read'] }));
  store.links.linkSession(link('s2', { choices: { cli: 'claude', model: 'opus', effort: '', permissions: {} } }));
  store.links.forgetProfile('a');
  assert.deepEqual(store.links.linkOf('s1').choices, { cli: 'claude', model: '', effort: '', permissions: { permissionMode: 'plan' } });
  assert.deepEqual(store.links.linkOf('s1').toolLimit, ['read']);
  assert.equal(store.links.linkOf('s2').choices, null);
});

test('a session that changes id stays the one others came from, with or without an agent of its own', () => {
  const { store } = agentStore();
  const links = store.links;
  links.linkSession(link('asked', { how: 'asked', fromSessionId: 'temp' }));
  assert.equal(links.moveLink('temp', 'real'), false, 'it has no link of its own to move');
  assert.equal(links.linkOf('asked').fromSessionId, 'real');
  links.linkSession(link('real'));
  assert.equal(links.moveLink('real', 'later'), true);
  assert.equal(links.linkOf('asked').fromSessionId, 'later');
});
