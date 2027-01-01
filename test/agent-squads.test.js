// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of agents on the database (src/main/agents/squads): the app's are read from its JSON until the user
// changes or deletes one, the user's are kept beside them; what a list says of their members; what is refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { profilesWorld } = require('./helpers/agent-profiles-world');
const { createAgentWorld } = require('./helpers/agent-tools-rig');

const { SquadStore } = require(paths.file('src/main/agents/squads/store.ts'));
const { squads: PACKED } = require(paths.file('src/common/squads/default-squads.json'));

const ONE = {
  id: 'one-squad',
  name: 'One squad',
  purpose: 'The first',
  how: 'In turn.',
  members: [
    { agent: 'debugger', part: 'Finds' },
    { agent: 'economist', part: '' },
  ],
};
const TWO = {
  id: 'two-squad',
  name: 'Two squad',
  purpose: 'A squad of squads',
  how: '',
  members: [
    { squad: 'one-squad', part: 'Starts' },
    { agent: 'economist', part: 'Ends' },
  ],
};
const fieldsOf = ({ name, purpose, how, members }) => ({ name, purpose, how, members });
const MINE = { name: 'My squad', purpose: 'Mine', how: '', members: ONE.members };

const world = () => profilesWorld({ squads: [ONE, TWO] });
const shown = (squads) => squads.store.list().map(({ id, origin }) => `${id} ${origin}`);
const row = (squads, id) => squads.rows().find((one) => one.id === id);
const refused = (run, message) => assert.throws(run, { message });

test('without squads given, they are the ones of the app’s file', () => {
  const store = new SquadStore(memoryDatabase());
  assert.deepEqual(
    store.list(),
    PACKED.map((squad) => ({ ...squad, origin: 'default' })),
  );
  assert.equal(store.changedDefaults(), 0);
});

test('one of the app’s that is changed or deleted leaves a row, and is back as it was when it is restored', () => {
  const { squads } = world().agents;
  squads.save('one-squad', { ...ONE, purpose: 'Another' });
  squads.remove('two-squad');
  assert.deepEqual(shown(squads), ['one-squad changed']);
  assert.equal(squads.state().changedDefaults, 2);
  squads.restore('two-squad');
  assert.deepEqual(shown(squads), ['one-squad changed', 'two-squad default']);
  squads.save('one-squad', ONE);
  assert.deepEqual(shown(squads), ['one-squad default', 'two-squad default'], 'written as the app has it, it is the app’s');
  squads.remove('one-squad');
  squads.save(null, MINE);
  squads.restoreDefaults();
  assert.deepEqual(shown(squads), ['one-squad default', 'two-squad default', 'my-squad own'], 'the user’s stay');
  assert.equal(squads.state().changedDefaults, 0);
});

test('a newer app that brings a squad with the id of one of the user’s does not take it, and one it no longer has stays when it was changed', () => {
  const db = memoryDatabase();
  const before = new SquadStore(db, { defaults: [ONE, TWO] });
  before.save('one-squad', { ...fieldsOf(ONE), how: 'My way.' });
  before.remove('two-squad');
  before.save('three-squad', MINE);
  const after = new SquadStore(db, { defaults: [{ ...ONE, id: 'three-squad' }] });
  assert.deepEqual(
    after.list().map(({ id, origin, name }) => [id, origin, name]),
    [
      ['one-squad', 'own', 'One squad'],
      ['three-squad', 'own', 'My squad'],
    ],
  );
  after.restoreDefaults();
  after.save('three-squad', { ...fieldsOf(ONE) });
  assert.deepEqual([after.get('three-squad').origin, after.changedDefaults()], ['own', 0]);
  after.remove('three-squad');
  assert.equal(after.get('three-squad').origin, 'default', 'without the user’s, the app’s is seen');
  assert.deepEqual(after.ids().toSorted(), ['one-squad', 'three-squad', 'two-squad']);
});

test('a list says who the members are, how many sessions they are at most and which squads they are in', () => {
  const { agents } = world();
  const one = row(agents.squads, 'one-squad');
  assert.deepEqual(one.members[0], { agent: 'debugger', part: 'Finds', slug: 'debugger', name: 'Debugger', role: 'Finds why something fails.', problem: '' });
  assert.deepEqual([one.sessions, one.usedBy, one.problem], [2, ['Two squad'], '']);
  const two = row(agents.squads, 'two-squad');
  assert.deepEqual(two.members[0], { squad: 'one-squad', part: 'Starts', slug: 'one-squad', name: 'One squad', role: 'The first', problem: '' });
  assert.equal(two.sessions, 4, 'the lead of the inner one and its two, and the agent');
  assert.deepEqual(agents.store.list(), [], 'a list makes no agent');
});

test('a member is the user’s agent when there is one, by its name of now, with what stops it from working', () => {
  const { agents } = createAgentWorld(undefined, [ONE, TWO]);
  const { squads } = agents;
  const first = () => row(squads, 'one-squad').members[0];
  const adopted = agents.adopt('debugger');
  agents.update(adopted.id, { name: 'Bug hunter' });
  assert.deepEqual([first().slug, first().name, first().problem], ['bug-hunter', 'Bug hunter', '']);
  agents.update(adopted.id, { callable: false });
  assert.equal(first().problem, 'You do not let sessions call it.');
  agents.store.save({ ...agents.store.get(adopted.id), callable: true, approved: false });
  assert.equal(first().problem, 'It waits for your approval.');
  agents.setStatus(adopted.id, 'archived');
  assert.equal(first().problem, 'It is archived.');
});

test('one of the user’s is kept by its own id, given by any of its names, and is said to be gone once it is deleted', () => {
  const { agents } = world();
  const { squads } = agents;
  const own = agents.create({ name: 'Reviewer', role: 'Reads' });
  const adopted = agents.adopt('economist');
  const id = squads.save(null, {
    ...MINE,
    members: [
      { agent: 'reviewer', part: '' },
      { agent: own.id, part: '' },
      { agent: adopted.id, part: '' },
      { agent: 'catalog:debugger', part: '' },
      { agent: 'nobody', part: '' },
    ],
  });
  assert.deepEqual(
    squads.store.get(id).members.map(({ agent }) => agent),
    [own.id, own.id, 'economist', 'debugger', 'nobody'],
  );
  agents.update(own.id, { name: 'Reader' });
  assert.equal(row(squads, id).members[0].slug, 'reader');
  agents.remove(own.id);
  const [gone, , , , nobody] = row(squads, id).members;
  for (const member of [gone, nobody]) assert.deepEqual([member.slug, member.name, member.problem], ['', 'Not here any more', 'It was deleted, or it never was on this computer.']);
  assert.equal(squads.save(id, { ...MINE, how: 'Changed.', members: squads.store.get(id).members }), id, 'it can still be changed');
});

test('of two agents made of one of the catalog, each is kept apart', () => {
  const { agents } = createAgentWorld(undefined, [ONE, TWO]);
  const first = agents.adopt('debugger');
  const second = { ...agents.duplicate(first.id), catalogId: 'debugger' };
  agents.store.save(second);
  const id = agents.squads.save(null, {
    ...MINE,
    members: [
      { agent: second.id, part: '' },
      { agent: first.id, part: '' },
    ],
  });
  assert.deepEqual(
    agents.squads.store.get(id).members.map(({ agent }) => agent),
    [second.id, 'debugger'],
  );
});

test('an agent of the user’s with the name of one of the catalog works in its place, as when a session names it', () => {
  const { agents } = world();
  const own = agents.create({ name: 'Debugger', role: 'Mine' });
  assert.equal(row(agents.squads, 'one-squad').members[0].role, 'Mine');
  assert.equal(agents.squads.known().refOf('debugger'), own.id);
});

test('a squad that has squads is in no other, and none is in itself', () => {
  const { squads } = world().agents;
  const deep = [{ squad: 'two-squad', part: '' }, ONE.members[0]];
  refused(() => squads.save(null, { ...MINE, members: deep }), 'Two squad has squads of its own: a squad inside another has agents only.');
  refused(() => squads.save('one-squad', { ...ONE, members: [{ squad: 'one-squad', part: '' }, ONE.members[0]] }), 'A squad cannot be a member of itself.');
  const id = squads.save(null, MINE);
  assert.equal(id, 'my-squad');
  refused(() => squads.save('one-squad', { ...ONE, members: [{ squad: id, part: '' }, ONE.members[0]] }), 'This squad is in Two squad: a squad inside another has agents only.');
});

test('one that goes too deep because the app’s was restored is told, and so is one that is not there any more', () => {
  const { squads } = world().agents;
  squads.save('two-squad', { ...TWO, members: ONE.members });
  const id = squads.save(null, {
    ...MINE,
    members: [
      { squad: 'two-squad', part: '' },
      { squad: 'one-squad', part: '' },
    ],
  });
  squads.restoreDefaults();
  assert.equal(row(squads, id).members[0].problem, 'It has squads of its own, and a squad inside another has agents only.');
  squads.remove('one-squad');
  assert.equal(row(squads, id).members[1].name, 'Not here any more');
  assert.equal(row(squads, id).sessions, 4);
});

test('names are one each: a squad, an agent and the presets of New squad… never share one', () => {
  const { agents } = world();
  const { squads } = agents;
  refused(() => squads.save(null, { ...MINE, name: 'one SQUAD' }), 'There is a squad called one SQUAD already.');
  refused(() => squads.save('ghost', MINE), 'This squad is not in the list any more.');
  for (const [name, id] of [
    ['Pair', 'pair-2'],
    ['Debugger', 'debugger-2'],
    ['My squad', 'my-squad'],
  ])
    assert.equal(squads.save(null, { ...MINE, name }), id);
  squads.save('my-squad', { ...MINE, name: 'Renamed' });
  assert.equal(squads.store.get('my-squad').name, 'Renamed', 'its id stays');
  assert.equal(agents.create({ name: 'My squad' }).slug, 'my-squad-2');
  const own = agents.create({ name: 'Other' });
  assert.equal(agents.update(own.id, { name: 'Two squad' }).slug, 'two-squad-2');
  assert.equal(agents.duplicate(own.id).slug, 'two-squad-copy');
});

test('a squad with the name of an agent that was there before it cannot be named, and is told', () => {
  const { agents } = world();
  const own = agents.create({ name: 'Other' });
  agents.store.save({ ...own, slug: 'one-squad' });
  assert.match(row(agents.squads, 'one-squad').problem, /^An agent has the same name/);
  assert.deepEqual(
    agents.squads.callable().map(({ id }) => id),
    ['two-squad'],
  );
});

test('a copy has a name and an id of its own, and every change is told', () => {
  const made = world();
  const { squads } = made.agents;
  assert.deepEqual([squads.duplicate('one-squad'), squads.duplicate('one-squad')], ['one-squad-copy', 'one-squad-copy-2']);
  const long = squads.save(null, { ...MINE, name: 'n'.repeat(60) });
  squads.duplicate(long);
  assert.equal(squads.store.get(squads.duplicate(long)).name, `${'n'.repeat(53)} copy 2`);
  refused(() => squads.duplicate('ghost'), 'This squad is not in the list any more.');
  refused(() => squads.remove('ghost'), 'This squad is not in the list any more.');
  made.events.length = 0;
  squads.restore('one-squad');
  squads.remove('one-squad-copy');
  assert.deepEqual(made.events, [['agent-squads-changed'], ['agent-squads-changed']]);
});
