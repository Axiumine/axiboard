// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent of the catalog goes back to its words, skills and settings with what it remembers (service.ts,
// restoreDefault; catalog-defaults.ts), and the squads' channels of a window (squads-ipc.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, seasoned } = require('./helpers/agent-package-world');

const SQUAD = {
  id: 'one-squad',
  name: 'One squad',
  purpose: 'The first',
  how: '',
  members: [
    { agent: 'debugger', part: '' },
    { agent: 'economist', part: '' },
  ],
};

test('its words, skills and settings are the catalog’s again; memory, actions, other skills and history stay', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const { id, firstUsedAt, revision } = seasoned(world);
  agents.update(id, { name: 'Counter', icon: 'globe' });
  const { skillBook, memories, actions } = agents.knowledge;
  const [check] = skillBook.stored(id).filter(({ name }) => name === 'double-check');
  skillBook.save(id, { id: check.id, name: 'double-check', description: 'Mine', body: 'Mine.' });
  const before = { memories: memories.list(id), actions: actions.list(id), skills: skillBook.stored(id).map(({ name }) => name) };
  assert.deepEqual(await world.ask('get-changed-agents'), [id]);

  const after = await world.ask('restore-default-agent', id);
  const { name, role, instructions, icon } = agents.catalog.agent('financial-analyst');
  assert.deepEqual([after.name, after.slug, after.role, after.instructions, after.icon], [name, 'financial-analyst', role, instructions, icon]);
  assert.deepEqual([after.model, after.effort, after.permissions, after.toolGroups, after.callable, after.proposes, after.approved], ['', '', {}, null, true, true, true]);
  assert.deepEqual([after.firstUsedAt, after.revision, after.catalogId], [firstUsedAt, revision + 1, 'financial-analyst']);
  assert.deepEqual({ memories: memories.list(id), actions: actions.list(id), skills: skillBook.stored(id).map((skill) => skill.name) }, before);
  assert.equal(skillBook.stored(id).find((skill) => skill.name === 'double-check').body, agents.catalog.skill('double-check').words.body);
  assert.deepEqual(
    agents.revisions(id).map(({ by }) => by),
    ['catalog', 'user', 'catalog'],
  );
  assert.deepEqual(await world.ask('get-changed-agents'), []);
});

test('all of those that changed go back at once: an archived one stays archived, and the user’s own are not touched', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const own = agents.create({ name: 'Mine', role: 'Mine' });
  const [first, second, third] = ['debugger', 'economist', 'financial-analyst'].map((id) => agents.adopt(id));
  agents.update(first.id, { model: 'opus' });
  agents.setStatus(first.id, 'archived');
  const { skillBook } = agents.knowledge;
  skillBook.setOn(skillBook.stored(third.id)[0].id, false);
  assert.deepEqual(await world.ask('restore-default-agents'), { restored: 2 });
  assert.deepEqual([agents.store.get(first.id).model, agents.store.get(first.id).status, agents.store.get(first.id).revision], ['', 'archived', 1]);
  assert.equal(skillBook.stored(third.id)[0].on, true);
  assert.deepEqual([agents.store.get(second.id), agents.store.get(own.id).role], [second, 'Mine']);
  assert.deepEqual(await world.ask('restore-default-agent', own.id), { error: 'Only an agent of the catalog has something to go back to.' });
  assert.match((await world.ask('restore-default-agent', 5)).error, /not one of the list/);
});

test('a skill of the catalog that was deleted comes back', (t) => {
  const { agents } = setup(t);
  const { id } = agents.adopt('financial-analyst');
  const { skillBook } = agents.knowledge;
  skillBook.remove(skillBook.stored(id)[0].id);
  agents.restoreDefault(id);
  assert.deepEqual(
    skillBook.stored(id).map(({ name, on }) => [name, on]),
    [['double-check', true]],
  );
});

test('a window lists, makes, copies, deletes and restores the squads', async (t) => {
  const world = setup(t, { squads: [SQUAD] });
  const list = async () => (await world.ask('get-agent-squads')).squads.map(({ id, origin }) => `${id} ${origin}`);
  assert.deepEqual(await list(), ['one-squad default']);
  assert.equal((await world.ask('get-agent-squads')).leadCli, 'claude');
  const { name, purpose, how, members } = SQUAD;
  assert.deepEqual(await world.ask('save-agent-squad', null, { name: 'Mine', purpose, how, members }), { id: 'mine' });
  assert.deepEqual(await world.ask('save-agent-squad', 'one-squad', { name, purpose, how: 'So.', members }), { id: 'one-squad' });
  assert.deepEqual(await world.ask('duplicate-agent-squad', 'mine'), { id: 'mine-copy' });
  assert.deepEqual(await world.ask('delete-agent-squad', 'mine'), { ok: true });
  assert.deepEqual(await list(), ['one-squad changed', 'mine-copy own']);
  assert.deepEqual(await world.ask('restore-agent-squad', 'one-squad'), { ok: true });
  await world.ask('delete-agent-squad', 'one-squad');
  assert.deepEqual(await world.ask('restore-default-squads'), { ok: true });
  assert.deepEqual(await list(), ['one-squad default', 'mine-copy own']);
  assert.match((await world.ask('save-agent-squad', '', {})).error, /not one of the list/);
  assert.ok(world.events.some(([channel]) => channel === 'agent-squads-changed'));
});
