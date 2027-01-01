// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list_agents, ask_agent, update_agent and read_guide, what a session is listed, and the limit of an agent's session on
// every tool (agents/agent-tools.ts), over fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const src = (name) => require(paths.file(`src/main/${name}`));
const { AgentTools, AGENT_TOOLS, withAgentTools, withoutAgentArgument } = src('agents/agent-tools.ts');
const { callableAgents, agentNamed } = src('agents/called-agent.ts');
const { INSTRUCTIONS, TOOLS } = src('session-control-tools.ts');
const { Refusal } = src('session-control-messages.ts');

/** Claude Code cuts a server's instructions after so many characters. */
const CLAUDE_KEEPS = 4096;

const profile = (slug, more = {}) => ({ slug, name: `Name of ${slug}`, role: 'a role', cli: 'codex', status: 'active', approved: true, callable: true, ...more });
const tool = (name) => [...TOOLS, ...AGENT_TOOLS].find((one) => one.name === name);
const namesOf = (tools) => tools.map(({ name }) => name);

const NONE_READY = { areas: [], agents: [] };
const readyAgent = (id, area, role) => ({ id, name: `Name of ${id}`, role, area, icon: 'globe', color: 'blue', skills: [] });
/** The catalog as sessions are offered it: an area with two agents, one with one, one with none left. */
const READY = {
  areas: [
    { id: 'design', name: 'Design' },
    { id: 'finance', name: 'Finance' },
    { id: 'games', name: 'Games' },
  ],
  agents: [readyAgent('ui-designer', 'design', 'draws screens'), readyAgent('artist', 'design', 'draws pictures'), readyAgent('economist', 'finance', 'explains markets')],
};

/** `links`: the agent's link of each session; `tasks`: the agent of each scheduled task. */
function setup({ profiles = [profile('reviewer')], links = {}, groups = {}, launchers = {}, tasks = {}, ready = NONE_READY, squads = [], ask, updates } = {}) {
  const world = { profiles, asked: [], updated: [], errors: [] };
  world.tools = new AgentTools({
    profiles: () => world.profiles,
    named: (slug) => agentNamed(world.profiles, slug),
    ready: () => ready,
    squads: () => squads,
    consult: {
      ask: async (asked, signal) => {
        world.asked.push({ asked, signal });
        return ask ? ask(asked) : { agent: asked.profile.slug, answer: 'yes' };
      },
    },
    limits: { linkOf: (id) => links[id] ?? null, groupsOf: (id) => groups[id] ?? null, launchersOf: (id) => launchers[id] ?? [] },
    brief: (one, projectId) => ({ agent: one.slug, projectId }),
    updates: {
      call: async (...args) => {
        world.updated.push(args);
        return updates ?? { created: true };
      },
    },
    taskAgentOf: (id) => tasks[id] ?? null,
    speakerOf: (id) => ({ session: `name of ${id}`, agent: null }),
    callerOf: () => ({ cli: 'claude', projectId: 'app' }),
    log: { error: (...args) => world.errors.push(args) },
  });
  return world;
}

const limitedTo = (...groups) => ({ profileId: 'p', toolLimit: groups });

test('sessions may call the agents that are at work, approved and open to them', () => {
  const all = [profile('ok'), profile('old', { status: 'archived' }), profile('new', { approved: false }), profile('mine', { callable: false })];
  assert.deepEqual(
    callableAgents(all).map(({ slug }) => slug),
    ['ok'],
  );
  assert.equal(agentNamed(all, 'ok').slug, 'ok');
  for (const slug of ['old', 'new', 'mine', 'none'])
    assert.throws(
      () => agentNamed(all, slug),
      (err) => err instanceof Refusal && err.message === `There is no agent "${slug}" that sessions may call. list_agents lists them.`,
    );
});

const listedBy = async (world, args = {}) => (await world.tools.call('s', tool('list_agents'), args)).value;
const REVIEWER = { agent: 'reviewer', name: 'Name of reviewer', role: 'a role', cli: 'codex' };

test('list_agents answers the user’s that sessions may call, and the names of the ready ones by area', async () => {
  const world = setup({ profiles: [profile('reviewer'), profile('hidden', { callable: false })], ready: READY });
  assert.deepEqual(await listedBy(world), {
    yours: [REVIEWER],
    areas: { design: 'ui-designer, artist', finance: 'economist' },
    note: '"area" or "search" says what each ready agent is for.',
  });
  assert.deepEqual(await listedBy(setup()), { yours: [REVIEWER] }, 'a build with no catalog says nothing of it');
});

test('list_agents with an area or a search says what each ready agent is for', async () => {
  const world = setup({ ready: READY });
  const row = (id, role, area) => ({ agent: id, name: `Name of ${id}`, role, area });
  const [designer, artist, economist] = [row('ui-designer', 'draws screens', 'design'), row('artist', 'draws pictures', 'design'), row('economist', 'explains markets', 'finance')];
  assert.deepEqual(await listedBy(world, { area: 'design' }), { yours: [REVIEWER], ready: [designer, artist] });
  assert.deepEqual(await listedBy(world, { search: 'who draws markets' }), { yours: [REVIEWER], ready: [designer, artist, economist] });
  assert.deepEqual(await listedBy(world, { area: 'finance', search: 'draws' }), { yours: [REVIEWER], ready: [] });
  assert.deepEqual(await world.tools.call('s', tool('list_agents'), { area: 'magic' }), { ok: false, error: 'There is no area "magic". The areas are: design, finance, games.' });
});

const PAIR = { id: 'pair-squad', origin: 'own', name: 'Pair squad', purpose: 'Draws and checks screens', how: 'First one, then the other.', members: [{ agent: 'ui-designer', part: 'Draws', slug: 'ui-designer', name: 'UI', role: 'draws', problem: '' }], sessions: 2, usedBy: [], problem: '' };

test('list_agents answers the squads too, those a search finds, and none for an area', async () => {
  const world = setup({ ready: READY, squads: [PAIR, { ...PAIR, id: 'books-squad', name: 'Books squad', purpose: 'Closes the books' }] });
  const row = { squad: 'pair-squad', name: 'Pair squad', purpose: 'Draws and checks screens', mostSessions: 2 };
  assert.deepEqual((await listedBy(world)).squads, [row, { ...row, squad: 'books-squad', name: 'Books squad', purpose: 'Closes the books' }]);
  assert.deepEqual((await listedBy(world, { search: 'check a screen' })).squads, [row]);
  assert.equal('squads' in (await listedBy(world, { search: 'markets' })), false);
  assert.equal('squads' in (await listedBy(world, { area: 'design' })), false);
});

test('list_agents with a squad answers what its lead needs, and says when there is none', async () => {
  const world = setup({ squads: [PAIR] });
  const { squad, how, members, note } = await listedBy(world, { squad: 'pair-squad' });
  assert.deepEqual([squad, how, members], ['pair-squad', 'First one, then the other.', [{ agent: 'ui-designer', name: 'UI', role: 'draws', part: 'Draws' }]]);
  assert.match(note, /^You lead this squad/);
  assert.deepEqual(await world.tools.call('s', tool('list_agents'), { squad: 'ghosts' }), { ok: false, error: 'There is no squad "ghosts". list_agents lists them.' });
});

test('with no agent to call, neither of the user nor of the catalog, nothing of them takes room in the list or in the instructions', () => {
  for (const profiles of [[], [profile('a', { status: 'archived' })], [profile('a', { approved: false })], [profile('a', { callable: false })]]) {
    const world = setup({ profiles });
    for (const sessionId of [null, 's']) {
      const listed = world.tools.listFor(sessionId, TOOLS);
      assert.equal(namesOf(listed).filter((name) => ['list_agents', 'ask_agent', 'agent_brief'].includes(name)).length, 0);
      for (const name of ['start_session', 'schedule_task']) assert.equal('agent' in listed.find((one) => one.name === name).inputSchema.properties, false, name);
      assert.ok(namesOf(listed).includes('update_agent'), 'a session can make the first one');
      assert.ok('agent' in listed.find((one) => one.name === 'update_agent').inputSchema.properties);
    }
    assert.equal(world.tools.instructionFor('s'), '');
  }
});

test('with one to call, of the user or only of the catalog, the agents’ tools and the "agent" arguments are listed and told of', () => {
  for (const world of [setup(), setup({ profiles: [], ready: READY })]) {
    const listed = world.tools.listFor(null, TOOLS);
    assert.ok(namesOf(listed).includes('list_agents') && namesOf(listed).includes('ask_agent'));
    assert.ok('agent' in listed.find((one) => one.name === 'start_session').inputSchema.properties);
    for (const sessionId of [null, 's']) assert.match(world.tools.instructionFor(sessionId), /Asked which agents there are, call list_agents/);
  }
});

test('a session is told not to do the work of an agent the user asks for, to propose some and wait when none is named, and the whole text fits what Claude Code keeps of it', () => {
  const said = setup({ ready: READY }).tools.instructionFor('s');
  assert.match(said, /wants that agent's work and not yours: do not do the task, or read its files, in its place/);
  assert.match(said, /propose the two or three .* and stop there until they choose/);
  assert.match(said, /Use no agent that neither the user nor your own instructions ask for/);
  assert.ok(`${INSTRUCTIONS}\n${said}`.length <= CLAUDE_KEEPS, 'Claude Code cuts what is over');
});

test('a tool with no "agent" is listed as it is', () => {
  const plain = tool('list_projects');
  assert.equal(withoutAgentArgument(plain), plain);
});

test('a limited session is listed what it may use, and told of the agents only if it may ask them', () => {
  const world = setup({ links: { s: limitedTo('read') } });
  const listed = namesOf(world.tools.listFor('s', TOOLS));
  assert.ok(listed.includes('list_agents') && listed.includes('list_sessions'));
  for (const name of ['ask_agent', 'agent_brief', 'start_session', 'update_agent', 'update_plan']) assert.ok(!listed.includes(name), name);
  assert.equal(world.tools.instructionFor('s'), '');
});

test('a call outside the limit is refused, and so is a tool in no set', () => {
  const world = setup({ links: { s: limitedTo('read') } });
  assert.equal(world.tools.refusalOf('s', 'update_plan', {}), 'This session may not use update_plan: the user limited which parts of Axiboard it can use.');
  assert.equal(world.tools.refusalOf('s', 'list_sessions', {}), null);
  assert.equal(world.tools.refusalOf('s', 'format_disk', {}), 'Unknown tool: format_disk.');
  assert.equal(world.tools.refusalOf('free', 'update_plan', {}), null);
});

test('a limited session plans only tasks that run as an agent, which keeps the limit', () => {
  const world = setup({ links: { s: limitedTo('sessions') }, tasks: { held: 'p', plain: undefined } });
  const refused = (name, args) => world.tools.refusalOf('s', name, args) !== null;
  assert.equal(refused('schedule_task', { name: 'n' }), true);
  assert.equal(refused('schedule_task', { agent: '' }), true);
  assert.equal(refused('schedule_task', { agent: 'reviewer' }), false);
  assert.equal(refused('update_schedules', { op: 'create' }), true);
  assert.equal(refused('update_schedules', { op: 'create', agent: 'reviewer' }), false);
  assert.equal(refused('update_schedules', { op: 'create', id: 'held' }), true, '"create" makes another task, whatever "id" says');
  for (const op of ['update', 'enable']) {
    assert.equal(refused('update_schedules', { op, id: 'held' }), false, op);
    assert.equal(refused('update_schedules', { op, id: 'plain' }), true, op);
    assert.equal(refused('update_schedules', { op }), true, op);
  }
  assert.equal(refused('update_schedules', { op: 'update', id: 'held', agent: '' }), true, 'taking the agent away drops the limit');
  for (const op of ['disable', 'run']) assert.equal(refused('update_schedules', { op, id: 'plain' }), false, op);
});

test('"enable" does not take an agent, so naming one cannot turn on a task that would run without the limit', () => {
  const world = setup({ links: { s: limitedTo('sessions') } });
  assert.match(world.tools.refusalOf('s', 'update_schedules', { op: 'enable', id: 'plain', agent: 'reviewer' }), /keeps the limit only when it runs as an agent/);
});

test('a limited session resumes only a session that may use no more than itself', () => {
  const links = { s: limitedTo('read', 'sessions'), narrower: limitedTo('read'), wider: limitedTo('read', 'plan') };
  const world = setup({ links });
  const why = (resume) => world.tools.refusalOf('s', 'start_session', { resume, prompt: 'go' });
  assert.equal(why('narrower'), null);
  assert.equal(why('s'), null);
  assert.match(why('wider'), /use "forkFrom", which keeps your limit/);
  assert.match(why('free'), /use "forkFrom"/);
  assert.equal(world.tools.refusalOf('s', 'start_session', { forkFrom: 'free', prompt: 'go' }), null);
  assert.equal(world.tools.refusalOf('s', 'start_session', { prompt: 'go' }), null);
});

test('ask_agent passes the question with who asks, its CLI and project, and the signal of the call', async () => {
  const world = setup();
  const stop = new AbortController();
  const result = await world.tools.call('s', tool('ask_agent'), { agent: 'reviewer', question: 'Is it right?', context: 'code' }, stop.signal);
  assert.deepEqual(result, { ok: true, value: { agent: 'reviewer', answer: 'yes' } });
  const [{ asked, signal }] = world.asked;
  assert.deepEqual([asked.callerId, asked.callerCli, asked.projectId, asked.question, asked.context, asked.speaker.session], ['s', 'claude', 'app', 'Is it right?', 'code', 'name of s']);
  assert.equal(signal, stop.signal);
  await world.tools.call('s', tool('ask_agent'), { agent: 'reviewer', question: 'No context?' });
  assert.equal(world.asked[1].asked.context, '');
  assert.equal(world.asked[1].signal.aborted, false);
});

test('ask_agent refuses an agent that may not be called and arguments out of their limits', async () => {
  const world = setup({ profiles: [profile('mine', { callable: false })] });
  assert.match((await world.tools.call('s', tool('ask_agent'), { agent: 'mine', question: 'q' })).error, /no agent "mine"/);
  for (const args of [{ agent: 'mine' }, { agent: 'mine', question: 'q'.repeat(8001) }, { agent: 'mine', question: 'q', context: 'c'.repeat(40_001) }, { agent: 'a'.repeat(81), question: 'q' }]) assert.equal((await world.tools.call('s', tool('ask_agent'), args)).ok, false);
  assert.equal(world.asked.length, 0);
});

test('agent_brief answers the text of an agent for the project of who asks, and refuses one that may not be called', async () => {
  const world = setup({ profiles: [profile('reviewer'), profile('mine', { callable: false })] });
  assert.deepEqual(await world.tools.call('s', tool('agent_brief'), { agent: 'reviewer' }), { ok: true, value: { agent: 'reviewer', projectId: 'app' } });
  assert.match((await world.tools.call('s', tool('agent_brief'), { agent: 'mine' })).error, /no agent "mine"/);
});

test('a failure is told in plain words and logged without the question', async () => {
  const world = setup({
    ask: () => {
      throw new Error('boom');
    },
  });
  const result = await world.tools.call('s', tool('ask_agent'), { agent: 'reviewer', question: 'a secret question' });
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.error, /boom|secret/);
  assert.equal(world.errors[0][0], '[agents] ask_agent failed');
  assert.doesNotMatch(JSON.stringify(world.errors.map(([first, err]) => [first, err.message])), /secret/);
});

test('update_agent goes to the updates, and read_guide answers the pages', async () => {
  const world = setup();
  assert.deepEqual(await world.tools.call('s', tool('update_agent'), { name: 'New' }), { ok: true, value: { created: true } });
  assert.deepEqual(world.updated[0].slice(0, 2), ['s', { name: 'New' }]);
  const pages = await world.tools.call('s', tool('read_guide'), {});
  assert.ok(pages.value.pages.length > 0);
  assert.equal((await world.tools.call('s', tool('read_guide'), { page: 'agents' })).value.page, 'agents');
});

/** A core that records its calls, and a caller check that knows "gone" is not running. */
function core() {
  const calls = [];
  return {
    calls,
    shared: { live: { currentId: (id) => (id === 'old-id' ? 's' : id) } },
    call: async (...args) => {
      calls.push(args);
      return { ok: true, value: 'core' };
    },
    checkCaller: (id) => (id === 'gone' ? { ok: false, error: 'Not open.' } : { ok: true, callerId: `current-${id}` }),
    toolsFor: async () => TOOLS,
    instructionsFor: async () => 'Base instructions',
  };
}

test('over the core: the limit holds for every tool by the caller’s current id, and the agents’ tools are answered here', async () => {
  const world = setup({ links: { s: limitedTo('read') } });
  const control = core();
  const over = withAgentTools(control, world.tools);
  assert.equal((await over.call('old-id', 'start_session', { prompt: 'p' })).ok, false, 'an old id does not get round the limit');
  assert.equal(control.calls.length, 0);
  assert.deepEqual(await over.call('free', 'list_sessions', {}), { ok: true, value: 'core' });
  assert.equal((await over.call('free', 'list_agents', {})).value.yours.length, 1);
  assert.deepEqual(await over.call('gone', 'list_agents', {}), { ok: false, error: 'Not open.' });
  const stop = new AbortController();
  await over.call('free', 'ask_agent', { agent: 'reviewer', question: 'q' }, { signal: stop.signal });
  assert.deepEqual([world.asked[0].asked.callerId, world.asked[0].signal], ['current-free', stop.signal]);
});

test('over the core: the list and the instructions are those of the asker', async () => {
  const over = withAgentTools(core(), setup().tools);
  assert.ok(namesOf(await over.toolsFor({ callerId: null })).includes('ask_agent'));
  assert.match(await over.instructionsFor({ callerId: null }), /^Base instructions\n- The user has agents/);
  const none = withAgentTools(core(), setup({ profiles: [] }).tools);
  assert.equal(await none.instructionsFor({ callerId: null }), 'Base instructions');
});

test('over the core: the agents that can be named are those the asker may call, the user’s first, and none for one that may not list them', async () => {
  const world = setup({ ready: READY, squads: [PAIR], links: { s: limitedTo('plan') } });
  const over = withAgentTools(core(), world.tools);
  const slugs = async (callerId) => (await over.mentionsFor({ callerId })).map(({ slug }) => slug);
  assert.deepEqual(await slugs(null), ['reviewer', 'pair-squad', 'ui-designer', 'artist', 'economist']);
  assert.deepEqual(await slugs('free'), await slugs(null));
  assert.deepEqual(await slugs('s'), []);
});
