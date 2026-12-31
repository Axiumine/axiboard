// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools an agent has of its own (src/main/agents/agent-own-tools.ts): told only to its sessions, and what a session
// writes with them waits for the user.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const paths = require('../testing/paths');
const { agentWorld } = require('./helpers/agent-knowledge-world');

const { AgentKnowledgeHub } = require(paths.file('src/main/agents/knowledge.ts'));
const { withAgentOwnTools } = require(paths.file('src/main/agents/agent-own-tools.ts'));

const WAITS = 'It waits for the user: nothing changes until they accept it.';
const NOTHING = 'The agent has this already, in use or waiting: nothing was added.';

function setup(t, { agentsReady = true, projectOf = () => 'shop' } = {}) {
  const world = agentWorld();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'own-tools-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const knowledge = new AgentKnowledgeHub({
    db: world.db,
    store: world.store,
    now: world.now,
    newId: world.newId,
    skillsRoot: root,
    projectIds: () => ['shop'],
    projectExists: (id) => id === 'shop',
    foldersOf: () => [],
    scan: () => [],
    titleOf: () => '',
    hasSymbol: async () => null,
    shortcutChanges: () => ({}),
    mac: true,
    changed: () => {},
    notify: () => ({ id: 1 }),
    log: { error: () => {} },
  });
  const passed = [];
  const errors = [];
  const control = {
    checkCaller: (id) => (id === 'stranger' ? { ok: false, error: 'Unknown session.' } : { ok: true, callerId: id }),
    call: async (...args) => {
      passed.push(args);
      return { ok: true, value: 'core' };
    },
    toolsFor: async () => [{ name: 'list_sessions' }],
  };
  const agents = { store: world.store, knowledge };
  const tools = withAgentOwnTools(control, { agents: () => (agentsReady ? agents : null), projectOf, log: { error: (...args) => errors.push(args) } });
  const call = (name, args, session = 's1') => tools.call(session, name, args);
  const names = async (callerId) => (await tools.toolsFor({ callerId })).map((tool) => tool.name);
  const actionsOf = async (callerId, name) => (await tools.toolsFor({ callerId })).find((tool) => tool.name === name).inputSchema.properties.action.enum;
  return { ...world, knowledge, tools, call, names, actionsOf, passed, errors };
}
function withAgent(t, more, options) {
  const world = setup(t, options);
  world.addAgent('a', more);
  world.link('s1', 'a');
  return world;
}
const BOTH = ['list_sessions', 'agent_memory', 'agent_skills'];
const refused = (error) => ({ ok: false, error });

test('a session of an agent is told the two tools, and others are not', async (t) => {
  const { names } = withAgent(t);
  assert.deepEqual(await names('s1'), BOTH);
  assert.deepEqual(await names('plain'), ['list_sessions']);
});

test('a connection that names no session is told them once there is an agent', async (t) => {
  const { names, actionsOf, addAgent } = setup(t);
  assert.deepEqual(await names(null), ['list_sessions']);
  addAgent('a', { proposes: false });
  assert.deepEqual(await names(null), BOTH);
  assert.deepEqual(await actionsOf(null, 'agent_memory'), ['list']);
  addAgent('b', { proposes: true });
  assert.deepEqual(await actionsOf(null, 'agent_skills'), ['list', 'read', 'propose']);
});

test('before the agents are made there is no tool of theirs', async (t) => {
  const { names, call } = setup(t, { agentsReady: false });
  assert.deepEqual(await names(null), ['list_sessions']);
  assert.deepEqual(await names('s1'), ['list_sessions']);
  assert.deepEqual(await call('agent_memory', { action: 'list' }), refused('Only a session of an Axiboard agent has this tool.'));
});

test('other tools go to the core, and a caller the core does not know is refused', async (t) => {
  const { call, passed } = withAgent(t);
  assert.deepEqual(await call('list_sessions', {}), { ok: true, value: 'core' });
  assert.equal(passed.length, 1);
  assert.deepEqual(await call('agent_memory', { action: 'list' }, 'stranger'), refused('Unknown session.'));
  assert.deepEqual(await call('agent_skills', { action: 'list' }, 'plain'), refused('Only a session of an Axiboard agent has this tool.'));
});

test('an agent that takes no proposals offers reading only, and a write is refused', async (t) => {
  const { call, actionsOf, knowledge } = withAgent(t, { proposes: false });
  assert.deepEqual(await actionsOf('s1', 'agent_memory'), ['list']);
  assert.deepEqual(await actionsOf('s1', 'agent_skills'), ['list', 'read']);
  assert.equal((await call('agent_memory', { action: 'propose', text: 'x' })).ok, false);
  assert.equal((await call('agent_skills', { action: 'propose', name: 'n', description: 'd', body: 'b' })).ok, false);
  assert.deepEqual(knowledge.memories.list('a'), []);
  assert.deepEqual(knowledge.skillBook.list('a'), []);
});

test('a proposed memory waits, is not listed until the user accepts it, and is said once', async (t) => {
  const { call, knowledge } = withAgent(t);
  const propose = { action: 'propose', text: 'The build takes long', kind: 'lesson', evidence: ['src/a.ts'] };
  assert.deepEqual(await call('agent_memory', propose), { ok: true, value: { status: WAITS } });
  assert.deepEqual(await call('agent_memory', propose), { ok: true, value: { status: NOTHING } });
  assert.deepEqual((await call('agent_memory', { action: 'list' })).value, { memories: [] });
  const [entry] = knowledge.memories.list('a');
  assert.deepEqual([entry.state, entry.projectId, entry.sourceSessionId], ['proposed', 'shop', 's1']);
});

test('the list names the scope of each memory and marks the pinned ones', async (t) => {
  const { call, knowledge } = withAgent(t);
  knowledge.memories.add('a', { text: 'Everywhere', pinned: true });
  knowledge.memories.add('a', { text: 'Here', projectId: 'shop' });
  const all = knowledge.memories.list('a');
  const repository = { ...all[0], id: 'r', text: 'Repo', projectId: null, repository: 'key', pinned: false };
  knowledge.memory = () => [...all, repository];
  const { value } = await call('agent_memory', { action: 'list' });
  assert.deepEqual(value.memories.map((one) => [one.text, one.scope, one.pinned]).sort(), [
    ['Everywhere', 'everywhere', true],
    ['Here', 'this project', undefined],
    ['Repo', 'this repository', undefined],
  ]);
});

test('a change and a removal name their memory, stay in the project of the session and wait', async (t) => {
  const { call, knowledge } = withAgent(t);
  const mine = knowledge.memories.add('a', { text: 'Old', projectId: 'shop' });
  const everywhere = knowledge.memories.add('a', { text: 'Global' });
  const needsId = refused('Give the id of the memory, as list shows it.');
  assert.deepEqual(await call('agent_memory', { action: 'propose_change', text: 'New' }), needsId);
  assert.deepEqual(await call('agent_memory', { action: 'propose_removal' }), needsId);
  assert.equal((await call('agent_memory', { action: 'propose_removal', id: everywhere.id })).ok, false);
  assert.equal((await call('agent_memory', { action: 'propose_change', id: mine.id, text: 'New' })).value.status, WAITS);
  assert.equal((await call('agent_memory', { action: 'propose_removal', id: mine.id })).value.status, WAITS);
  assert.equal(knowledge.memories.get(mine.id).text, 'Old');
});

test('the project is the one the session is in now, else the one it started in; in none, nothing is proposed', async (t) => {
  const moved = withAgent(t, {}, { projectOf: () => null });
  await moved.call('agent_memory', { action: 'propose', text: 'x' });
  assert.equal(moved.knowledge.memories.list('a')[0].projectId, 'shop');
  const nowhere = withAgent(t, {}, { projectOf: () => null });
  nowhere.link('s2', 'a', null);
  assert.deepEqual(await nowhere.call('agent_memory', { action: 'propose', text: 'x' }, 's2'), refused('This session is in no project, so it cannot propose a memory.'));
  assert.deepEqual((await nowhere.call('agent_memory', { action: 'list' }, 's2')).value, { memories: [] });
});

test('skills are listed and read only when approved; a read is counted', async (t) => {
  const { call, knowledge } = withAgent(t);
  const { id } = knowledge.skillBook.save('a', { name: 'release', description: 'How', body: 'Steps' });
  assert.equal((await call('agent_skills', { action: 'propose', name: 'draft', description: 'd', body: 'b' })).value.status, WAITS);
  assert.deepEqual((await call('agent_skills', { action: 'list' })).value, { skills: [{ name: 'release', description: 'How' }] });
  assert.deepEqual((await call('agent_skills', { action: 'read', name: 'release' })).value, { name: 'release', description: 'How', body: 'Steps' });
  assert.equal(knowledge.skillBook.get(id).used, 1);
  const none = refused('This agent has no skill with this name. list shows those it has.');
  assert.deepEqual(await call('agent_skills', { action: 'read', name: 'draft' }), none);
  assert.deepEqual(await call('agent_skills', { action: 'read' }), none);
  assert.equal((await call('agent_skills', { action: 'propose', name: 'release', description: 'How', body: 'Steps' })).value.status, NOTHING);
});

test('a failure that is a bug is logged without what the session wrote', async (t) => {
  const { call, knowledge, errors } = withAgent(t);
  knowledge.propose = () => {
    throw new Error('boom');
  };
  const outcome = await call('agent_memory', { action: 'propose', text: 'private words' });
  assert.equal(outcome.ok, false);
  assert.ok(!outcome.error.includes('boom'));
  assert.equal(errors[0][0], '[agents] agent_memory failed');
  assert.ok(!errors.flat().map(String).join(' ').includes('private words'));
});

test('a skill with files is read with their names and the folder they are in', async (t) => {
  const { call, knowledge } = withAgent(t);
  const files = [{ path: 'scripts/run.sh', text: '#!/bin/sh\n' }];
  knowledge.skillBook.install('a', { name: 'release', description: 'How', body: 'Steps', files }, 'catalog');
  const { value } = await call('agent_skills', { action: 'read', name: 'release' });
  assert.deepEqual(value.files, ['scripts/run.sh']);
  assert.equal(fs.readFileSync(path.join(value.folder, 'scripts', 'run.sh'), 'utf8'), '#!/bin/sh\n');
  knowledge.skillFolder = () => null;
  assert.deepEqual((await call('agent_skills', { action: 'read', name: 'release' })).value, { name: 'release', description: 'How', body: 'Steps', files: ['scripts/run.sh'] });
});
