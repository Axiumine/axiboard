// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session sees of the others: list_sessions, list_projects, read_session
// and read_plan, with the three values of "What sessions can read of other
// sessions" (agentSessionsRead).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession, createManageApp, createWorld } = require('../testing/manage-app');

const WHERE = ' The user decides what sessions can read in Settings › CLIs & sessions.';
const ids = (rows) => rows.map((row) => row.sessionId);

test('list_sessions marks the caller, what the user has not looked at, the track, a star and the archived', async () => {
  const world = createWorld();
  world.rows.get('child').starred = 1;
  world.unread = ['child', 'gone'];
  const app = createManageApp(world);
  const [lead, child] = await app.use('list_sessions');
  assert.deepEqual([lead.you, lead.track, lead.unread, lead.starred], [true, 'Parser', undefined, undefined]);
  assert.deepEqual([child.you, child.track, child.unread, child.starred, child.archived], [undefined, undefined, true, true, undefined]);
});

test('list_sessions of the project has when each was last active, and pages of 50', async () => {
  const world = createWorld();
  for (let i = 0; i < 60; i++) addSession(world, `s${i}`, { live: null });
  const app = createManageApp(world);
  const first = await app.use('list_sessions', { scope: 'project' });
  const second = await app.use('list_sessions', { scope: 'project', offset: 50 });
  assert.deepEqual([first.length, second.length, new Set([...ids(first), ...ids(second)]).size], [50, 13, 63]);
  assert.equal(first[0].modified, '2026-01-02T03:04:05.000Z');
  assert.equal(ids(first).includes('stranger'), false);
});

test('list_sessions has the archived ones only when asked', async () => {
  const world = createWorld();
  addSession(world, 'put-away', { live: null, archived: 1 });
  const app = createManageApp(world);
  assert.equal(ids(await app.use('list_sessions', { scope: 'project' })).includes('put-away'), false);
  const all = await app.use('list_sessions', { scope: 'project', archived: true });
  assert.equal(all.find((row) => row.sessionId === 'put-away').archived, true);
});

test("list_sessions of another project needs the user's word; of your own, by its name, it does not", async () => {
  const app = createManageApp();
  assert.deepEqual(ids(await app.use('list_sessions', { project: 'app' })).sort(), ['child', 'lead', 'neighbour']);
  const refusal = `Sessions can look at their own project only.${WHERE}`;
  for (const agentSessionsRead of ['squad', 'project']) {
    app.world.settings.agentSessionsRead = agentSessionsRead;
    assert.equal(await app.refused('list_sessions', { project: 'Shop' }), refusal, agentSessionsRead);
  }
  app.world.settings.agentSessionsRead = 'all';
  assert.deepEqual(ids(await app.use('list_sessions', { project: 'shop' })), ['stranger']);
  assert.equal(await app.refused('list_sessions', { project: 'nowhere' }), 'No project named "nowhere".');
});

test('read_session: the squad, then the project, then every project, as the user decides', async () => {
  const world = createWorld();
  for (const id of ['child', 'neighbour', 'stranger']) world.messages[id] = [{ role: 'user', text: `said in ${id}` }];
  const app = createManageApp(world);
  const reads = async (sessionId) => {
    const { ok, error, value } = await app.control.call('lead', 'read_session', { sessionId });
    return ok ? value[0]?.text : error;
  };
  const outOfSquad = `That session is not in your squad.${WHERE}`;
  const outOfProject = `That session is not in your project.${WHERE}`;
  const expected = {
    squad: ['said in child', outOfSquad, outOfSquad, outOfSquad],
    project: ['said in child', 'said in neighbour', outOfProject, outOfProject],
    all: ['said in child', 'said in neighbour', 'said in stranger', 'There is no session with this id.'],
  };
  for (const [level, answers] of Object.entries(expected)) {
    world.settings.agentSessionsRead = level;
    assert.deepEqual(await Promise.all(['child', 'neighbour', 'stranger', 'nobody'].map(reads)), answers, level);
  }
});

test('a wider reading does not let a session wait for, stop or write to another', async () => {
  const app = createManageApp(createWorld({ agentSessionsRead: 'all' }));
  const refusal = 'That session is not in your squad.';
  assert.equal(await app.refused('wait_for_sessions', { sessionIds: ['neighbour'] }), refusal);
  assert.equal(await app.refused('stop_session', { sessionId: 'neighbour' }), refusal);
  assert.equal(await app.refused('send_message', { to: 'neighbour', subject: 'Hi', body: '' }), refusal);
});

test('read_session goes further back with skip', async () => {
  const world = createWorld();
  world.messages.child = Array.from({ length: 8 }, (_, i) => ({ role: 'user', text: `m${i}` }));
  const app = createManageApp(world);
  const read = async (args) => (await app.use('read_session', { sessionId: 'child', ...args })).map((message) => message.text);
  assert.deepEqual(await read({ last: 3 }), ['m5', 'm6', 'm7']);
  assert.deepEqual(await read({ last: 3, skip: 3 }), ['m2', 'm3', 'm4']);
  assert.deepEqual(await read({ last: 3, skip: 6 }), ['m0', 'm1']);
  assert.deepEqual(await read({ last: 3, skip: 20 }), []);
});

test('list_projects has the archived ones when asked, and says which projects and tracks are done', async () => {
  const world = createWorld();
  world.tracks.app.push({ id: 't2', name: 'Lexer', status: 'done' });
  const app = createManageApp(world);
  assert.deepEqual(
    (await app.use('list_projects')).map(({ name, done }) => [name, done]),
    [
      ['App', undefined],
      ['Shop', undefined],
    ],
  );
  const all = await app.use('list_projects', { archived: true });
  assert.deepEqual(
    all.map(({ name, done }) => [name, done]),
    [
      ['App', undefined],
      ['Shop', undefined],
      ['Old', true],
    ],
  );
  assert.deepEqual(
    all[0].tracks.map(({ name, done }) => [name, done]),
    [
      ['Parser', undefined],
      ['Lexer', true],
    ],
  );
});

test('read_plan has the index of every project at once, without the empty plans', async () => {
  const world = createWorld();
  const phase = (id, items) => ({ id, title: `Phase ${id}`, done: false, items: items.map((done, i) => ({ id: `${id}-${i}`, text: 'x', done })) });
  world.plans = {
    app: { phases: [phase('a', [true, false]), { ...phase('b', []), archivedAt: '2026-01-01' }], todos: [{ id: 't', text: 'Later', done: false }] },
    shop: { phases: [], todos: [] },
    old: { phases: [phase('o', [false])], todos: [] },
  };
  const app = createManageApp(world);
  assert.deepEqual(await app.use('read_plan', { everyProject: true }), [
    {
      project: { id: 'app', name: 'App' },
      phases: [{ id: 'a', title: 'Phase a', openItems: 1, totalItems: 2 }],
      openTodos: 1,
      archived: { phases: 1, todos: 0 },
    },
  ]);
  assert.equal(await app.refused('read_plan', { everyProject: true, todos: true }), 'With "everyProject", read_plan gives only the index. Ask for the rest one project at a time.');
  world.plans.app = { error: 'The plan cannot be read.' };
  assert.deepEqual(await app.use('read_plan', { everyProject: true }), [], 'one that cannot be read is left out');
  world.plans = undefined;
  assert.equal(await createManageApp(world).refused('read_plan', { everyProject: true }), "Axiboard cannot reach the projects' plans now.");
});
