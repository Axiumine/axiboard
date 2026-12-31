// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a session names (src/main/agents/called-agent.ts, service.ts adopt, app/agent-tools-wiring.ts): one of the
// user's or one of the catalog, which becomes the user's by being called, and what a question teaches it.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createAgentApp, createAgentWorld } = require('./helpers/agent-tools-rig');

const { calledAgent, foundInCatalog, slugOfNamed } = require(paths.file('src/main/agents/called-agent.ts'));
const { Refusal } = require(paths.file('src/main/session-control-messages.ts'));

const idsOf = (rows) => rows.map(({ id }) => id);
const refusedWith = (run, message) => assert.throws(run, (err) => err instanceof Refusal && message.test(err.message));
const usedAt = (agents, id) => agents.store.get(id).firstUsedAt;

test('an agent of the catalog that is called becomes the user’s, approved, with its skills, and is not yet used', () => {
  const { agents } = createAgentWorld();
  const agent = calledAgent(agents, 'debugger');
  assert.deepEqual([agent.slug, agent.name, agent.catalogId, agent.origin, agent.approved, agent.firstUsedAt], ['debugger', 'Debugger', 'debugger', 'catalog', true, null]);
  assert.equal(agent.instructions, 'You find why something fails.');
  for (const name of ['double-check', 'plain-words']) assert.ok(agents.knowledge.skillBook.named(agent.id, name), name);
  assert.equal(calledAgent(agents, 'debugger').id, agent.id, 'called again, it is the same one');
  assert.equal(agents.store.list().length, 1);
});

test('an agent of the user with that slug is never passed over for the one of the catalog', () => {
  const { agents, add } = createAgentWorld();
  const own = add({ name: 'Debugger' });
  assert.equal(calledAgent(agents, 'debugger').id, own.id);
  agents.update(own.id, { callable: false });
  refusedWith(() => calledAgent(agents, 'debugger'), /^There is no agent "debugger" that sessions may call\./);
  assert.equal(agents.store.list().length, 1);
});

test('one that was renamed is still the one the catalog’s id calls, and one the user closed to sessions stays closed', () => {
  const { agents } = createAgentWorld();
  const agent = agents.adopt('economist');
  agents.update(agent.id, { name: 'Markets' });
  assert.equal(calledAgent(agents, 'economist').id, agent.id);
  assert.equal(calledAgent(agents, 'markets').id, agent.id);
  agents.update(agent.id, { callable: false });
  refusedWith(() => calledAgent(agents, 'economist'), /^The user does not let sessions call Markets\.$/);
  agents.update(agent.id, { callable: true });
  agents.setStatus(agent.id, 'archived');
  refusedWith(() => calledAgent(agents, 'economist'), /does not let sessions call/);
  assert.equal(agents.store.list().length, 1, 'no second copy gets round it');
});

test('a name that is neither the user’s nor the catalog’s makes nothing', () => {
  const { agents } = createAgentWorld();
  refusedWith(() => calledAgent(agents, 'astrologer'), /^There is no agent "astrologer"/);
  refusedWith(() => calledAgent(agents, '../debugger'), /There is no agent/);
  assert.deepEqual(agents.store.list(), []);
});

test('an agent whose skills cannot all be installed is not left half made', (t) => {
  const { agents } = createAgentWorld();
  const { skillBook } = agents.knowledge;
  const install = skillBook.install.bind(skillBook);
  t.mock.method(skillBook, 'install', (profileId, words, source) => {
    if (words.name === 'plain-words') throw new Error('disk full');
    return install(profileId, words, source);
  });
  assert.throws(() => agents.adopt('debugger'), /disk full/);
  assert.deepEqual(agents.store.list(), []);
});

test('the catalog does not offer one that another agent of the user keeps from being called', () => {
  const { agents, add } = createAgentWorld();
  const own = add({ name: 'Economist' });
  agents.update(own.id, { callable: false });
  assert.deepEqual(idsOf(foundInCatalog(agents, 'finance')), ['financial-analyst']);
});

test('an agent is found by its slug or by its id in the catalog, and nothing is made to find it', () => {
  const { agents } = createAgentWorld();
  assert.equal(slugOfNamed(agents, 'economist'), 'economist');
  assert.deepEqual(agents.store.list(), []);
  const { id } = agents.adopt('economist');
  agents.update(id, { name: 'Markets' });
  assert.equal(slugOfNamed(agents, 'economist'), 'markets');
  assert.equal(slugOfNamed(agents, 'markets'), 'markets');
});

test('the catalog offers what matches and is not the user’s yet, twenty at most', () => {
  const { agents } = createAgentWorld();
  assert.deepEqual(idsOf(foundInCatalog(agents, 'finance')), ['financial-analyst', 'economist']);
  agents.adopt('financial-analyst');
  assert.deepEqual(idsOf(foundInCatalog(agents, 'finance')), ['economist']);
  const many = Array.from({ length: 30 }, (_, at) => ({ id: `a${at}` }));
  assert.equal(foundInCatalog({ store: agents.store, catalog: { search: () => many } }, 'a').length, 20);
});

/** An app whose session "lead" has one agent of its own to call, so the tools of the agents are there. */
function app() {
  const made = createAgentApp();
  made.add({ name: 'Scout', role: 'looks' });
  made.cli.answer = 'Looks right.';
  const profileOf = (catalogId) => made.agents.store.ofCatalog(catalogId);
  const waiting = (profileId) => made.agents.knowledge.memories.list(profileId);
  return { ...made, profileOf, waiting };
}

test('list_agents with a search gives the ready agents, and naming one starts a session with it, its first use', async () => {
  const { use, launches, profileOf } = app();
  const listed = await use('list_agents', { search: 'markets' });
  assert.deepEqual(
    listed.filter(({ from }) => from === 'catalog').map(({ agent }) => agent),
    ['economist'],
  );
  assert.equal(profileOf('economist'), null, 'a list makes nothing');
  await use('start_session', { prompt: 'Read the markets.', agent: 'economist' });
  assert.equal(launches[0].spec.options.agentProfileId, profileOf('economist').id);
});

test('asking an agent of the catalog uses it, and what it would remember waits for the user', async () => {
  const { use, cli, profileOf, waiting, agents } = app();
  cli.answer = 'Rates went up.\n\nRemember: The shop sells in euros.\nRemember: Prices are reviewed in March.';
  const answer = await use('ask_agent', { agent: 'economist', question: 'Why?' });
  assert.deepEqual([answer.agent, answer.answer], ['economist', 'Rates went up.']);
  const { id } = profileOf('economist');
  assert.ok(usedAt(agents, id));
  assert.deepEqual(
    waiting(id)
      .map(({ text, state, projectId }) => [text, state, projectId])
      .sort(),
    [
      ['Prices are reviewed in March.', 'proposed', 'app'],
      ['The shop sells in euros.', 'proposed', 'app'],
    ],
  );
});

test('a session outside every project uses the agent but leaves no memory, and reads what it would remember', async () => {
  const { use, cli, world, profileOf, waiting, agents } = app();
  world.rows.get('lead').projectId = null;
  cli.answer = 'Yes.\nRemember: A fact.';
  assert.equal((await use('ask_agent', { agent: 'economist', question: 'q' })).answer, 'Yes.\nRemember: A fact.');
  const { id } = profileOf('economist');
  assert.ok(usedAt(agents, id));
  assert.deepEqual(waiting(id), []);
});

test('one that was reset while it answered is not used by it and keeps nothing', async (t) => {
  const { use, cli, profileOf, waiting, agents } = app();
  t.mock.method(agents, 'isSame', () => false);
  cli.answer = 'Yes.\nRemember: A fact.';
  assert.equal((await use('ask_agent', { agent: 'economist', question: 'q' })).answer, 'Yes.\nRemember: A fact.');
  const { id } = profileOf('economist');
  assert.equal(usedAt(agents, id), null);
  assert.deepEqual(waiting(id), []);
});

test('a memory that cannot be kept is logged, and stays in the answer', async (t) => {
  const { use, cli, world, profileOf, waiting, agents } = app();
  t.mock.method(agents.knowledge.memories, 'propose', () => {
    throw new Error('no room');
  });
  cli.answer = 'Yes.\nRemember: A fact.';
  assert.equal((await use('ask_agent', { agent: 'economist', question: 'q' })).answer, 'Yes.\nRemember: A fact.');
  const { id } = profileOf('economist');
  assert.deepEqual(waiting(id), []);
  assert.equal(world.errors.at(-1)[0], `[agents] what ${id} learnt from a question could not be kept`);
});
