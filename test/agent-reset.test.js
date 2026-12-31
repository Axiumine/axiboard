// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent that starts again as new (src/main/agents/service.ts reset, store.ts, knowledge-store.ts forgetLearnt), on the
// real stores: what goes, what stays, and that nothing of its past reaches its next session.
const test = require('node:test');
const assert = require('node:assert/strict');
const { plain, seasoned, setup } = require('./helpers/agent-package-world');

const AT = '2026-01-02T03:04:05.000Z';
const LATER = '2999-01-02T03:04:05.000Z';
const count = (world, table, id) => world.database.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE profileId = ?`).get(id).n;
const linked = (world, sessionId, profile, more = {}) => world.agents.store.links.linkSession({ sessionId, profileId: profile.id, profileName: profile.name, revision: profile.revision, how: 'user', fromSessionId: null, projectId: 'p1', choices: null, toolLimit: null, startedAt: AT, ...more });
const planned = (world, id) => world.database.prepare("INSERT INTO schedules (id, projectId, name, prompt, every, created, enabled, agentProfileId) VALUES ('t1', 'p1', 'Report', 'p', 'day', ?, 1, ?)").run(AT, id);

test('one of the catalog is as the catalog has it, and is in the catalog again', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const before = seasoned(world);
  linked(world, 's1', before);
  world.database.prepare('INSERT INTO agent_profile_limits (profileId, weeklyTokens) VALUES (?, 5)').run(before.id);
  world.database.prepare("INSERT INTO agent_instruction_proposals (profileId, instructions, \"by\", at) VALUES (?, 'x', 'session', ?)").run(before.id, AT);
  agents.update(before.id, { name: 'Numbers', icon: 'list' });

  const after = await world.ask('reset-agent-profile', before.id);
  const asNew = setup(t).agents.adopt('financial-analyst');
  for (const key of ['name', 'slug', 'role', 'instructions', 'cli', 'model', 'effort', 'permissions', 'toolGroups', 'callable', 'proposes', 'icon', 'color', 'status', 'origin', 'approved', 'catalogId', 'firstUsedAt']) assert.deepEqual(after[key], plain(asNew)[key], key);
  assert.deepEqual([after.id, after.sortOrder, after.firstUsedAt], [before.id, before.sortOrder, null]);
  assert.deepEqual(
    agents.revisions(after.id).map(({ instructions, by }) => [instructions, by]),
    [[asNew.instructions, 'catalog']],
  );
  assert.ok(after.revision > before.revision, 'a session of before had another');
  assert.deepEqual(
    agents.knowledge.skillBook.list(after.id).map(({ name, on, approvedHash, proposal, used }) => [name, on, approvedHash !== '', proposal, used]),
    [['double-check', true, true, null, 0]],
  );
  for (const table of ['agent_profile_memory', 'agent_profile_actions', 'agent_profile_sessions', 'agent_profile_limits', 'agent_instruction_proposals']) assert.equal(count(world, table, after.id), 0, table);
  assert.equal(agents.store.textsFrom(after.id), 'financial-analyst');
  assert.equal(agents.adopt('financial-analyst').id, after.id, 'the catalog leads to the same one');
});

test('one of the user’s keeps its instructions, skills and settings and forgets what it learnt', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const { id } = agents.create({ name: 'Reviewer', role: 'Reviews', instructions: 'Look twice.', permissions: { permissionMode: 'plan' } });
  const { actions, memories, skillBook } = agents.knowledge;
  actions.save(id, { name: 'Check', prompt: 'check it', opens: 'session' });
  memories.add(id, { text: 'Small steps' });
  memories.propose({ profileId: id, projectId: 'p1', sessionId: 's1' }, { text: 'Tests first' });
  const words = { description: 'd', body: 'b' };
  skillBook.install(id, { name: 'mine', ...words }, 'me', { used: 4, lastUsedAt: AT });
  skillBook.propose(id, 's1', { name: 'mine', description: 'd', body: 'Another.' });
  skillBook.propose(id, 's1', { name: 'theirs', ...words });
  skillBook.importOne(id, { name: 'copied', ...words }, 'my folder');
  agents.noteUse(id);
  const before = agents.store.get(id);

  const after = await world.ask('reset-agent-profile', id);
  assert.deepEqual(after, { ...plain(before), firstUsedAt: null, createdAt: after.createdAt, updatedAt: after.updatedAt });
  assert.deepEqual(memories.list(id), []);
  assert.equal(actions.list(id).length, 1);
  assert.deepEqual(
    skillBook.list(id).map(({ name, body, used, lastUsedAt, proposal }) => [name, body, used, lastUsedAt, proposal?.body ?? null]),
    [
      ['copied', '', 0, null, 'b'],
      ['mine', 'b', 0, null, null],
    ],
    'one the user copied still waits for them; what a session proposed is gone',
  );
});

test('its past sessions stay with its name, and its next one knows nothing of them', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const { links } = agents.store;
  const profile = agents.adopt('economist');
  linked(world, 's1', profile, { choices: { cli: 'claude', model: 'opus', effort: 'high', permissions: { permissionMode: 'plan' } } });
  await world.ask('reset-agent-profile', profile.id);
  assert.equal(agents.sessions(profile.id, 0).total, 0);
  assert.deepEqual(links.idsOf(profile.id), []);
  assert.deepEqual(agents.knowledge.recent(profile.id, 'p1', 's2'), []);
  const past = links.linkOf('s1');
  assert.notEqual(past.profileId, profile.id);
  assert.equal(agents.store.get(past.profileId), null);
  assert.deepEqual([past.profileName, past.choices.permissions, past.choices.model], ['Economist', { permissionMode: 'plan' }, ''], 'gone on with, it may do no more than it could');
  // One that was being started when the reset came was given the memory of before.
  linked(world, 'late', profile);
  assert.equal(links.linkOf('late').profileId, past.profileId);
  assert.equal(agents.store.get(profile.id).firstUsedAt, null);
  linked(world, 's2', agents.store.get(profile.id), { startedAt: LATER });
  assert.deepEqual([links.linkOf('s2').profileId, agents.store.get(profile.id).firstUsedAt], [profile.id, LATER], 'and it is used again from there');
});

test('its scheduled tasks and its places in the projects stay', async (t) => {
  const world = setup(t);
  const { id } = seasoned(world);
  planned(world, id);
  world.agents.setDefault('project', 'p1', id);
  await world.ask('reset-agent-profile', id);
  assert.equal(world.agents.defaults('p1').project, id);
  assert.deepEqual({ ...world.database.prepare('SELECT enabled, agentProfileId FROM schedules').get() }, { enabled: 1, agentProfileId: id });
});

test('another agent is not touched, nor is one that has a session open', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const one = seasoned(world);
  const other = agents.adopt('economist');
  agents.knowledge.memories.add(other.id, { text: 'Rates move late' });
  agents.noteUse(other.id);
  linked(world, 'open', one);
  world.sessions.set('open', { sessionId: 'open' });
  assert.match((await world.ask('reset-agent-profile', one.id)).error, /has a session open/);
  assert.deepEqual(agents.store.get(one.id), one);
  world.sessions.clear();
  await world.ask('reset-agent-profile', one.id);
  assert.equal(agents.knowledge.memories.list(other.id).length, 1);
  assert.ok(agents.store.get(other.id).firstUsedAt);
  assert.match((await world.ask('reset-agent-profile', 'gone')).error, /no such agent/);
});

test('one the catalog has no more is reset as the user’s own, and a reset that fails changes nothing', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const agent = seasoned(world);
  const install = t.mock.method(agents.knowledge.skillBook, 'install', () => {
    throw new Error('disk full');
  });
  assert.equal((await world.ask('reset-agent-profile', agent.id)).error, 'disk full');
  assert.deepEqual(agents.store.get(agent.id), agent);
  assert.ok(agents.knowledge.memories.list(agent.id).length > 3);
  install.mock.restore();
  t.mock.method(agents.catalog, 'has', () => false);
  const after = await world.ask('reset-agent-profile', agent.id);
  assert.deepEqual([after.instructions, after.firstUsedAt], [agent.instructions, null]);
  assert.deepEqual(agents.knowledge.memories.list(agent.id), []);
});

test('an archived one stays archived, and one whose trials run is not reset', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const { id } = agents.adopt('economist');
  agents.setStatus(id, 'archived');
  assert.equal((await world.ask('reset-agent-profile', id)).status, 'archived');
  agents.trials = { overview: () => ({ busyWith: id }) };
  assert.match((await world.ask('reset-agent-profile', id)).error, /trials are running/);
});

test('what was asked before a reset finds another agent, and one the catalog has no more says so in the list', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const asked = agents.adopt('economist');
  const own = agents.create({ name: 'Reviewer' });
  assert.ok(agents.isSame(asked) && agents.isSame(own));
  await new Promise((next) => setTimeout(next, 5));
  for (const { id } of [asked, own]) await world.ask('reset-agent-profile', id);
  assert.deepEqual([agents.isSame(asked), agents.isSame(own), agents.isSame({ id: 'gone', createdAt: '' })], [false, false, false]);
  assert.deepEqual(
    agents.rows().map((row) => row.catalogGone),
    [undefined, undefined],
  );
  t.mock.method(agents.catalog, 'has', () => false);
  assert.deepEqual(
    agents.rows().map((row) => row.catalogGone),
    [true, undefined],
  );
});
