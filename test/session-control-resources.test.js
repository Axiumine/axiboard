// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents as MCP resources (src/main/session-control-resources.ts), which Claude Code lists when the user types `@`:
// the messages answered without HTTP, the calls of a window and of a paired device, and the whole app put together.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRpcHandler } = require(paths.file('src/main/session-control-mcp.ts'));
const { mentionAgents, registerSessionAgents } = require(paths.file('src/main/agents/mentions.ts'));
const { createAgentApp } = require('./helpers/agent-tools-rig');

const AGENTS = [
  { slug: 'reviewer', name: 'Reviewer', role: 'reads diffs' },
  { slug: 'ui-designer', name: 'UI designer', role: 'draws screens', area: 'Design' },
];

/** What the server answers to one message, over a control that knows these agents (undefined: a server without them). */
async function answered(method, params, mentionsFor = async ({ callerId }) => (callerId === 's1' ? AGENTS : [])) {
  const control = { tools: () => [], call: async () => ({ ok: true, value: null }), ...(mentionsFor && { mentionsFor }) };
  const handle = createRpcHandler({ control, log: { error: (...args) => assert.fail(args.join(' ')) }, appVersion: '1' });
  const answer = await handle({ jsonrpc: '2.0', id: 1, method, params }, { resolveCaller: () => ({ ok: true, callerId: 's1' }), signal: new AbortController().signal });
  return answer.error ?? answer.result;
}

test('each agent the session may call is a resource, with what it is for', async () => {
  assert.deepEqual((await answered('initialize', {})).capabilities, { tools: {}, resources: {} });
  assert.deepEqual(await answered('resources/list'), {
    resources: [
      { uri: 'agent://reviewer', name: 'Reviewer', description: 'reads diffs', mimeType: 'text/plain' },
      { uri: 'agent://ui-designer', name: 'UI designer', description: 'draws screens', mimeType: 'text/plain' },
    ],
  });
  assert.deepEqual(await answered('resources/templates/list'), { resourceTemplates: [] });
});

test('the one that is picked says who it is and how to have it work, never its instructions', async () => {
  const { contents } = await answered('resources/read', { uri: 'agent://ui-designer' });
  assert.deepEqual([contents.length, contents[0].uri, contents[0].mimeType], [1, 'agent://ui-designer', 'text/plain']);
  assert.match(contents[0].text, /^"UI designer" is an agent of the user in Axiboard.*draws screens\n.*start_session with "agent": "ui-designer".*ask_agent/);
});

test('a squad that is picked says that the session leads it', async () => {
  const squad = { slug: 'pair-squad', name: 'Pair squad', role: 'works in two', isSquad: true };
  const { contents } = await answered('resources/read', { uri: 'agent://pair-squad' }, async () => [squad]);
  assert.match(contents[0].text, /^"Pair squad" is a squad of agents.*works in two\nYou lead it: call list_agents .* "squad": "pair-squad"/);
});

test('an agent that is not there, or that this session may not call, is not found', async () => {
  for (const params of [{ uri: 'agent://nobody' }, { uri: 'reviewer' }, {}, undefined]) assert.equal((await answered('resources/read', params)).code, -32002);
  assert.equal((await answered('resources/read', { uri: 'agent://reviewer' }, async () => [])).code, -32002);
});

test('a server without agents, as that of the apps outside Axiboard, has no resources', async () => {
  assert.deepEqual((await answered('initialize', {}, null)).capabilities, { tools: {} });
  for (const method of ['resources/list', 'resources/read', 'resources/templates/list']) assert.equal((await answered(method, {}, null)).code, -32601);
});

test('the user’s come first, and a ready one has the name of its area', () => {
  const profile = { slug: 'mine', name: 'Mine', role: 'a role', status: 'active', approved: true, callable: true };
  const ready = (area) => ({ id: 'economist', name: 'Economist', role: 'explains', area, icon: '', color: '', skills: [] });
  const offered = { profiles: [profile, { ...profile, slug: 'closed', callable: false }], ready: { areas: [{ id: 'finance', name: 'Finance' }], agents: [ready('finance'), ready('gone')] } };
  const squads = [{ id: 'pair-squad', name: 'Pair squad', purpose: 'works in two' }];
  assert.deepEqual(mentionAgents({ ...offered, squads }), [
    { slug: 'mine', name: 'Mine', role: 'a role' },
    { slug: 'pair-squad', name: 'Pair squad', role: 'works in two', isSquad: true },
    { slug: 'economist', name: 'Economist', role: 'explains', area: 'Finance' },
    { slug: 'economist', name: 'Economist', role: 'explains', area: 'gone' },
  ]);
});

test('a window is given those of a session that has the tools, by the id it has now', async () => {
  const handlers = new Map();
  const control = { shared: { live: { currentId: (id) => (id === 'temporary' ? 'real' : id) } }, mentionsFor: async ({ callerId }) => [{ slug: callerId, name: '', role: '' }] };
  registerSessionAgents({ handle: (channel, run) => handlers.set(channel, run) }, control, (id) => id === 'real');
  const ask = (id) => handlers.get('get-session-agents')(null, id);
  assert.deepEqual(await ask('temporary'), [{ slug: 'real', name: '', role: '' }]);
  assert.deepEqual(await ask('without-tools'), []);
  assert.deepEqual(await ask(undefined), []);
});

test('in the app, a session names the agents of the catalog, and one whose agent may start no other names nobody', async () => {
  const app = createAgentApp();
  const slugs = async (callerId) => (await app.control.mentionsFor({ callerId })).map(({ slug }) => slug);
  assert.deepEqual(await slugs('lead'), ['debugger', 'financial-analyst', 'economist']);
  assert.deepEqual(await slugs(null), ['debugger', 'financial-analyst', 'economist']);
});
