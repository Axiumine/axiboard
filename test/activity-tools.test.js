// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which a session looks into what the agents did: search_actions,
// read_activity and read_action (src/main/manage/activity-tools.ts), and the
// sessions a review was given to read (src/main/manage/read-scope.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession, createManageApp, createWorld } = require('../testing/manage-app');
const { at, by, call, commit, result, usage } = require('../testing/activity-rig');
const paths = require('../testing/paths');

const { MANAGE_TOOLS } = require(paths.file('src/main/manage/manage-tools'));
const { ReadScope, isGivenBy } = require(paths.file('src/main/manage/read-scope'));

const APP = '/Users/demo/app';
const SHOP = '/Users/demo/shop';

/** The world of the tools, with what the agents of its sessions did. */
async function setup(settings = {}, { actionTexts } = {}) {
  const world = createWorld(settings);
  if (actionTexts) world.actionTexts = actionTexts;
  const app = createManageApp(world);
  await app.use('read_activity');
  const { store } = world.activity.service;
  const seed = (sessionId, projectPath, events) => commit(store, { sessionId, projectPath, title: `Work of ${sessionId}` }, events);
  seed('lead', APP, [call('l1', at(1, 10), 'Bash', 'npm test'), result('l1', at(1, 10, 0, 3), 'error'), call('l2', at(1, 10, 1), 'Read', `${APP}/CLAUDE.md`), result('l2', at(1, 10, 1, 1)), call('l3', at(1, 10, 2), 'Bash', `${'x'.repeat(400)}`), usage(at(1, 10), 'claude-opus-4-5', { input: 1_000_000 })]);
  seed('child', APP, [by('worker', call('c1', at(1, 11), 'Bash', 'npm test')), result('c1', at(1, 11, 0, 2))]);
  seed('neighbour', APP, [call('n1', at(1, 12), 'Bash', 'npm test'), result('n1', at(1, 12, 0, 1), 'error'), call('n2', at(2, 12), 'Edit', `${APP}/a.ts`)]);
  seed('stranger', SHOP, [call('s1', at(1, 13), 'Bash', 'ls'), call('s2', at(1, 13, 1), 'Read', `${SHOP}/x`)]);
  return { app, world, store, service: world.activity.service };
}

const targets = (answer) => answer.actions.map((action) => action.target);

test('search_actions: the actions of the sessions the caller may read in its project', async () => {
  const { app } = await setup();
  const answer = await app.use('search_actions', {});
  assert.equal(answer.sessionsSearched, 2);
  assert.equal(answer.more, false);
  assert.deepEqual(answer.actions.map(({ sessionId }) => sessionId).sort(), ['child', 'lead', 'lead', 'lead']);
  assert.equal(answer.actions.find((action) => action.sessionId === 'child').subagent, 'worker');
  assert.ok(!('agent' in answer.actions[0]));
  assert.equal(answer.actions.find((action) => action.target.startsWith('xxx')).target, `${'x'.repeat(300)}…`);
});

test('search_actions: with the project level the neighbours count, with every project another project may be named', async () => {
  const project = await setup({ agentSessionsRead: 'project' });
  assert.equal((await project.app.use('search_actions', {})).sessionsSearched, 3);
  assert.equal(await project.app.refused('search_actions', { project: 'Shop' }), 'Sessions can look at their own project only. The user decides what sessions can read in Settings › CLIs & sessions.');
  const everything = await setup({ agentSessionsRead: 'all' });
  assert.deepEqual(targets(await everything.app.use('search_actions', { project: 'Shop' })).sort(), [`${SHOP}/x`, 'ls']);
  assert.equal(await everything.app.refused('search_actions', { project: 'Nowhere' }), 'No project named "Nowhere".');
});

test('search_actions: what is asked, and a page after another', async () => {
  const { app } = await setup({ agentSessionsRead: 'project' });
  assert.deepEqual(targets(await app.use('search_actions', { text: 'npm' })).sort(), ['npm test', 'npm test', 'npm test']);
  assert.deepEqual(targets(await app.use('search_actions', { tool: 'Edit' })), [`${APP}/a.ts`]);
  assert.equal((await app.use('search_actions', { failed: true })).actions.length, 2);
  assert.equal((await app.use('search_actions', { failed: false })).actions.length, 6);
  assert.equal((await app.use('search_actions', { since: '2026-12-02T00:00:00Z' })).actions.length, 1);
  assert.equal((await app.use('search_actions', { until: '2026-12-02T00:00:00Z' })).actions.length, 5);
  const first = await app.use('search_actions', { limit: 3 });
  assert.equal(first.actions.length, 3);
  assert.equal(first.more, true);
  const second = await app.use('search_actions', { limit: 10, after: first.actions.at(-1).id });
  assert.equal(second.actions.length, 3);
  assert.equal(second.more, false);
});

test('search_actions: one session, in its order, when the caller may read it', async () => {
  const { app } = await setup();
  const answer = await app.use('search_actions', { sessionId: 'lead' });
  assert.deepEqual(targets(answer).slice(0, 2), ['npm test', `${APP}/CLAUDE.md`]);
  assert.equal(answer.sessionsSearched, 1);
  assert.equal(await app.refused('search_actions', { sessionId: 'neighbour' }), 'That session is not in your squad. The user decides what sessions can read in Settings › CLIs & sessions.');
});

test('search_actions: a time that is not one is refused, and one that is, is read as ISO', async () => {
  const { app } = await setup();
  assert.equal(await app.refused('search_actions', { since: 'yesterday' }), '"since" must be a time such as 2026-01-31T09:00:00Z.');
  assert.equal(await app.refused('search_actions', { until: 'soon' }), '"until" must be a time such as 2026-01-31T09:00:00Z.');
  assert.equal((await app.use('search_actions', { since: '2026-12-01T10:30:00+01:00' })).actions.length, 4);
});

test('the tools of the activity need a project: a caller in none must name one', async () => {
  const world = createWorld({ agentSessionsRead: 'all' });
  addSession(world, 'loner', { project: 'nowhere', folder: '/Users/demo/free' });
  world.rows.set('loner', { sessionId: 'loner' });
  const app = createManageApp(world);
  assert.equal(await app.refused('search_actions', {}, 'loner'), 'Your session is in no project: name one, or a session.');
  assert.equal(await app.refused('read_activity', {}, 'loner'), 'Your session is in no project: name one, or a session.');
  assert.equal((await app.use('read_activity', { project: 'App' }, 'loner')).totals.actions, 0);
});

test('a project that turned the index off has no actions to search or read', async () => {
  const { app, service } = await setup();
  service.store.saveSetting('app', 'index', 'off');
  assert.equal(await app.refused('search_actions', {}), 'The index of the actions is turned off in the settings of this project.');
  assert.equal(await app.refused('read_activity', {}), 'The index of the actions is turned off in the settings of this project.');
});

test('read_activity: the numbers of the sessions the caller may read', async () => {
  const { app } = await setup();
  const answer = await app.use('read_activity', {});
  assert.deepEqual(answer.totals, { sessions: 2, actions: 4, errors: 1, agents: 1 });
  assert.deepEqual(answer.tools, [
    { tool: 'Bash', count: 3, errors: 1 },
    { tool: 'Read', count: 1, errors: 0 },
  ]);
  assert.deepEqual(answer.repeatedCommands, [{ target: 'npm test', count: 2, errors: 1, sessions: 2 }]);
  assert.equal(answer.usage[0].costUsd, 5);
  assert.deepEqual(answer.signals, []);
});

test('read_activity: a session of its own, a span, and the signals with the ids of their actions', async () => {
  const { app, store } = await setup({ agentSessionsRead: 'project' });
  commit(
    store,
    { sessionId: 'neighbour', projectPath: APP },
    Array.from({ length: 10 }, (_, i) => call(`r${i}`, at(3, 9, i), 'Read', `${APP}/CLAUDE.md`)),
  );
  const own = await app.use('read_activity', { sessionId: 'neighbour' });
  assert.equal(own.totals.sessions, 1);
  const [signal] = own.signals;
  assert.deepEqual([signal.subject, signal.actions.length], [`${APP}/CLAUDE.md`, 5]);
  assert.match(signal.detail, /read 10 times in 1 session/);
  assert.equal((await app.use('read_activity', { sessionId: 'neighbour', since: at(3, 9) })).totals.actions, 10);
  assert.equal((await app.use('read_activity', { sessionId: 'neighbour', until: at(3, 9) })).totals.actions, 2);
  assert.equal(await app.refused('read_activity', { until: 'never' }), '"until" must be a time such as 2026-01-31T09:00:00Z.');
});

test('the size of the outputs: in the numbers, in the largest ones and in each action, when it is known', async () => {
  const { app, store } = await setup();
  assert.ok(!('largestOutputs' in (await app.use('read_activity', {}))));
  commit(store, { sessionId: 'lead', projectPath: APP }, [{ kind: 'output', id: 'l2', at: at(1, 10, 1, 2), outputChars: 42 }]);
  const answer = await app.use('read_activity', {});
  assert.deepEqual(
    answer.largestOutputs.map(({ tool, outputChars }) => [tool, outputChars]),
    [['Read', 42]],
  );
  assert.equal(answer.tools.find(({ tool }) => tool === 'Read').outputChars, 42);
  const found = await app.use('search_actions', { tool: 'Read' });
  assert.equal(found.actions[0].outputChars, 42);
});

test('read_activity: no cost or no signals when the project turned them off', async () => {
  const { app, service } = await setup();
  service.saveSetting('app', 'cost', 'off');
  service.saveSetting('app', 'review', 'off');
  const answer = await app.use('read_activity', {});
  assert.ok(!('usage' in answer) && !('signals' in answer));
  assert.equal(answer.totals.actions, 4);
});

test('read_activity: nothing is kept of a session that is in no project, and it is said', async () => {
  const world = createWorld({ agentSessionsRead: 'all' });
  addSession(world, 'loner', { folder: '/Users/demo/free' });
  world.rows.set('loner', { sessionId: 'loner' });
  const app = createManageApp(world);
  await app.use('read_activity');
  const refusal = 'This session is in no project: what is done is kept only for the sessions of a project.';
  assert.equal(await app.refused('read_activity', { sessionId: 'loner' }, 'loner'), refusal);
  assert.equal(await app.refused('search_actions', { sessionId: 'loner' }, 'loner'), refusal);
});

test('read_activity: a session of a project that did nothing yet has nothing, and no refusal', async () => {
  const world = createWorld({ agentSessionsRead: 'all' });
  addSession(world, 'fresh', { folder: APP });
  world.rows.set('fresh', { sessionId: 'fresh' });
  world.cached.set('fresh', { projectPath: APP });
  const app = createManageApp(world);
  await app.use('read_activity');
  const answer = await app.use('read_activity', { sessionId: 'fresh' }, 'fresh');
  assert.equal(answer.totals.actions, 0);
  assert.ok('usage' in answer && 'signals' in answer);
});

test('read_action: what an action was given and answered, from its transcript', async () => {
  const { app, service } = await setup({}, { actionTexts: { l1: { input: '{"command":"npm test"}', output: 'FAIL' } } });
  const { id } = service.queries.search(['lead'], { sessionId: 'lead', limit: 1 }).actions[0];
  assert.deepEqual(await app.use('read_action', { id }), {
    id,
    sessionId: 'lead',
    at: at(1, 10),
    tool: 'Bash',
    target: 'npm test',
    state: 'error',
    durationMs: 3000,
    input: '{"command":"npm test"}',
    output: 'FAIL',
  });
  const longId = service.queries.search(['lead'], { text: 'xxxx' }).actions[0].id;
  assert.deepEqual(await app.use('read_action', { id: longId }).then(({ input, output }) => [input, output]), [null, null]);
});

test('read_action: an action of a session the caller may not read is not there for it', async () => {
  const { app, service } = await setup();
  const neighbour = service.queries.search(['neighbour'], { sessionId: 'neighbour', limit: 1 }).actions[0].id;
  assert.equal(await app.refused('read_action', { id: neighbour }), 'There is no action with this id among those you may read.');
  assert.equal(await app.refused('read_action', { id: 99999 }), 'There is no action with this id among those you may read.');
});

test('a review reads the sessions it was given, and no others', async () => {
  const { app, service } = await setup();
  service.store.addReview({ id: 'r1', projectId: 'app', sessionId: 'lead', at: at(1), scope: { sessionIds: ['neighbour', 'stranger'], until: at(1) } });
  assert.equal((await app.use('search_actions', { sessionId: 'neighbour' })).actions.length, 2);
  assert.equal((await app.use('read_activity', { sessionId: 'stranger' })).totals.actions, 2);
  const unread = service.queries.search(['neighbour'], { sessionId: 'neighbour', limit: 1 }).actions[0].id;
  assert.equal((await app.use('read_action', { id: unread })).sessionId, 'neighbour');
  assert.match(await app.refused('search_actions', { sessionId: 'child2' }), /not in your squad/);
  assert.match(await app.refused('search_actions', { sessionId: 'neighbour' }, 'child'), /not in your squad/);
});

test('the read scope: a session given by the user is readable whatever the level', () => {
  const given = new Set(['a>b']);
  const scope = (isGiven) => new ReadScope({ squadOf: () => null, projectOf: () => null, exists: () => false, levelOf: () => 'squad', ...(isGiven && { isGiven }) });
  assert.equal(scope().mayRead('a', 'b'), false);
  assert.equal(scope((caller, id) => given.has(`${caller}>${id}`)).mayRead('a', 'b'), true);
  assert.equal(scope((caller, id) => given.has(`${caller}>${id}`)).mayRead('a', 'c'), false);
});

test('whether a review gave a session to another: only when there is an app to ask', () => {
  const store = { reviewed: (id) => (id === 'reviewer' ? ['a', 'b'] : []), continuedFrom: (id) => (id === 'continuing' ? ['c'] : []) };
  const app = { activity: () => ({ service: { store } }) };
  assert.equal(isGivenBy(app, 'reviewer', 'a'), true);
  assert.equal(isGivenBy(app, 'reviewer', 'z'), false);
  assert.equal(isGivenBy(app, 'other', 'a'), false);
  assert.equal(isGivenBy(app, 'continuing', 'c'), true);
  assert.equal(isGivenBy(app, 'continuing', 'a'), false);
  assert.equal(isGivenBy(app, 'c', 'continuing'), false);
  assert.equal(isGivenBy(undefined, 'reviewer', 'a'), false);
});

test('a session that continues another reads that one and no other, at the narrowest level', async () => {
  const { app, service } = await setup();
  service.store.addHandoff({ sessionId: 'lead', fromSessionId: 'neighbour', projectId: 'app', title: 'Before', at: at(1) });
  assert.equal((await app.use('search_actions', { sessionId: 'neighbour' })).actions.length, 2);
  assert.equal((await app.use('read_activity', { sessionId: 'neighbour' })).totals.actions, 2);
  const unread = service.queries.search(['neighbour'], { sessionId: 'neighbour', limit: 1 }).actions[0].id;
  assert.equal((await app.use('read_action', { id: unread })).sessionId, 'neighbour');
  assert.match(await app.refused('search_actions', { sessionId: 'stranger' }), /not in your squad/);
  assert.match(await app.refused('search_actions', { sessionId: 'neighbour' }, 'child'), /not in your squad/);
});

test('a session that changed id before it was continued is read as the one that was chosen, at every level', async () => {
  for (const agentSessionsRead of ['squad', 'project']) {
    const { app, world, service } = await setup({ agentSessionsRead });
    world.messages.neighbour = [{ role: 'user', text: 'chosen' }];
    world.messages.branch = [{ role: 'user', text: 'branched' }];
    // As the app does at a /branch: the live state and the rows first, then the event.
    world.live.set('branch', { ...world.live.get('neighbour'), sessionId: 'branch' });
    world.live.delete('neighbour');
    world.cached.set('branch', { ...world.cached.get('neighbour'), sessionId: 'branch' });
    world.rows.set('branch', { ...world.rows.get('neighbour'), sessionId: 'branch' });
    app.control.onLiveEvent('session-forked', ['neighbour', 'branch']);
    service.store.addHandoff({ sessionId: 'lead', fromSessionId: 'neighbour', projectId: 'app', title: 'Before', at: at(1) });
    const read = async (sessionId) => (await app.control.call('lead', 'read_session', { sessionId })).value;
    assert.deepEqual(await read('neighbour'), world.messages.neighbour, agentSessionsRead);
    assert.equal((await app.use('search_actions', { sessionId: 'neighbour' })).actions.length, 2, agentSessionsRead);
    // A change after the link is followed, as the link follows it (activity/store.ts, changeHandoffId).
    service.store.changeHandoffId('neighbour', 'branch');
    assert.deepEqual(await read('neighbour'), world.messages.branch, agentSessionsRead);
  }
});

test('the three tools are described for the agents that read them', () => {
  const tools = Object.fromEntries(MANAGE_TOOLS.map((tool) => [tool.name, tool]));
  assert.deepEqual(Object.keys(tools.search_actions.inputSchema.properties).sort(), ['after', 'failed', 'limit', 'project', 'sessionId', 'since', 'text', 'tool', 'until']);
  assert.deepEqual(Object.keys(tools.read_activity.inputSchema.properties).sort(), ['project', 'sessionId', 'since', 'until']);
  assert.deepEqual(tools.read_action.inputSchema.required, ['id']);
  for (const name of ['search_actions', 'read_activity', 'read_action']) assert.ok(tools[name].description.length > 40, name);
});

test('a session whose transcript is gone is still read by those who may read its project', async () => {
  const gone = async (settings) => {
    const { app, store, service } = await setup(settings);
    commit(store, { sessionId: 'gone', projectPath: APP }, [call('g1', at(3), 'Bash', 'make gone'), result('g1', at(3, 11))]);
    commit(store, { sessionId: 'gone-shop', projectPath: SHOP }, [call('g2', at(3), 'Bash', 'make shop')]);
    const idOf = (sessionId) => service.queries.search([sessionId], {}).actions[0].id;
    return { app, id: idOf('gone'), shopId: idOf('gone-shop') };
  };
  const squad = await gone({});
  assert.equal((await squad.app.use('search_actions', { text: 'gone' })).actions.length, 0);
  assert.match(await squad.app.refused('search_actions', { sessionId: 'gone' }), /not in your squad/);
  assert.match(await squad.app.refused('read_action', { id: squad.id }), /no action with this id/);

  const project = await gone({ agentSessionsRead: 'project' });
  assert.deepEqual(targets(await project.app.use('search_actions', { text: 'gone' })), ['make gone']);
  assert.deepEqual(targets(await project.app.use('search_actions', { sessionId: 'gone' })), ['make gone']);
  assert.equal((await project.app.use('read_action', { id: project.id })).sessionId, 'gone');
  assert.match(await project.app.refused('read_action', { id: project.shopId }), /no action with this id/);
  assert.match(await project.app.refused('search_actions', { sessionId: 'gone-shop' }), /not in your project/);

  const everything = await gone({ agentSessionsRead: 'all' });
  assert.equal((await everything.app.use('read_action', { id: everything.shopId })).sessionId, 'gone-shop');
  assert.match(await everything.app.refused('search_actions', { sessionId: 'nobody' }), /no session with this id/);
});
