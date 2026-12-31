// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which part of Axiboard each tool is in and what a session may use of them (agents/agent-toolsets.ts), and the list
// the settings of an agent show of them.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const src = (name) => require(paths.file(`src/main/${name}`));
const { toolLimitOf, isToolAllowed, toolSetOf, toolsOfSet } = src('agents/agent-toolsets.ts');
const { agentToolSets, registerAgentToolSets } = src('agents/ipc-toolsets.ts');
const { AGENT_TOOLS } = src('agents/agent-tools.ts');
const { TOOLS } = src('session-control-tools.ts');
const { SCREEN_TOOLS } = src('screen/screen-tools.ts');
const { QUEUE_TOOLS } = src('merge-queue/session-tools.ts');
const { WAIT_TOOL } = src('agents/wait-tools.ts');
const { TOOL_GROUPS } = require(paths.file('src/common/agent-tool-groups.ts'));
const { AGENT_TOOL_GROUPS } = require(paths.file('shared/src/agent-profile.ts'));

const EVERY = [...TOOLS, ...AGENT_TOOLS, ...SCREEN_TOOLS, ...QUEUE_TOOLS, WAIT_TOOL].map(({ name }) => name);

/** Sessions by id: what their link says, who started each, and what each agent has today. */
const sources = ({ links = {}, groups = {}, launchers = {} }) => ({
  linkOf: (id) => links[id] ?? null,
  groupsOf: (profileId) => groups[profileId],
  launchersOf: (id) => launchers[id] ?? [],
});

test('every tool a session is given is in exactly one set, and one in no set is refused to everyone', () => {
  const sets = [...AGENT_TOOL_GROUPS, 'own'];
  for (const name of EVERY) assert.equal(sets.filter((set) => toolsOfSet(set).includes(name)).length, 1, name);
  assert.equal(toolSetOf('rm_everything'), undefined);
  assert.equal(isToolAllowed('rm_everything', ['read', 'sessions'], true), false);
  assert.equal(isToolAllowed('constructor', ['read', 'sessions'], true), false);
  assert.equal(isToolAllowed('a_new_tool', null, false), true, 'who has no limit loses no tool that nobody has put in a set yet');
});

test('a session with no agent, started by none, has no limit', () => {
  assert.equal(toolLimitOf('a', sources({})), null);
  assert.equal(toolLimitOf('a', sources({ links: { a: { profileId: 'p', toolLimit: null } }, groups: { p: null } })), null);
});

test('the limit saved at the start is cut to the parts the agent has today, in the order of the list', () => {
  const world = sources({ links: { a: { profileId: 'p', toolLimit: ['sessions', 'plan', 'read'] } }, groups: { p: ['devices', 'sessions', 'read'] } });
  assert.deepEqual(toolLimitOf('a', world), ['read', 'sessions']);
});

test('an agent that was deleted since leaves the limit saved with the session', () => {
  assert.deepEqual(toolLimitOf('a', sources({ links: { a: { profileId: 'gone', toolLimit: ['plan'] } } })), ['plan']);
  assert.equal(toolLimitOf('a', sources({ links: { a: { profileId: 'gone', toolLimit: null } } })), null);
});

test('a session keeps the limits of everyone that started it, however far up, so it cannot get round them', () => {
  const world = sources({
    links: { parent: { profileId: 'p', toolLimit: ['read', 'sessions'] }, grandparent: { profileId: 'q', toolLimit: null } },
    groups: { p: null, q: ['read', 'plan'] },
    launchers: { child: ['parent', 'grandparent'] },
  });
  assert.deepEqual(toolLimitOf('child', world), ['read']);
});

test('the agent’s own memory and skills are its sessions’ alone, and a limit is by part', () => {
  assert.equal(isToolAllowed('agent_memory', [], true), true);
  assert.equal(isToolAllowed('agent_memory', null, false), false);
  assert.equal(isToolAllowed('start_session', ['read'], true), false);
  assert.equal(isToolAllowed('start_session', ['sessions'], false), true);
  assert.equal(isToolAllowed('start_session', null, false), true);
});

test('the settings of an agent list every part with its tools, each with the first sentence of what it does', () => {
  const handlers = new Map();
  registerAgentToolSets({ handle: (channel, fn) => handlers.set(channel, fn) });
  const listed = handlers.get('get-agent-tool-sets')();
  assert.deepEqual(listed, agentToolSets());
  assert.deepEqual(
    listed.map(({ group }) => group),
    [...AGENT_TOOL_GROUPS],
  );
  assert.deepEqual(Object.keys(TOOL_GROUPS), [...AGENT_TOOL_GROUPS]);
  const tools = new Map(listed.flatMap(({ tools: each }) => each.map(({ name, what }) => [name, what])));
  assert.equal(tools.get('list_agents'), "The user's agents that sessions may call: each with its slug, name, role and CLI.");
  assert.doesNotMatch(tools.get('ask_agent'), /\. It has its own/, 'one sentence');
  for (const [name, what] of tools) assert.ok(what.length > 0, `${name} has no words`);
});
