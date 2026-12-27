// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an app outside Axiboard may read and change (external/external-control.ts,
// client-view.ts, client-reads.ts, tool-list.ts): only the tools of its level,
// only in the projects the user chose, and what was said only when they allowed it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { addSession, createWorld } = require('../testing/manage-app');
const { createExternalApp } = require('../testing/external-app');

const { TOOLS } = require(srcPaths.file('session-control-tools'));
const { QuotaReads } = require(srcPaths.file('src/main/external/client-reads'));
const { instructionsFor, toolsFor } = require(srcPaths.file('src/main/external/tool-list'));

const READ = ['list_projects', 'list_sessions', 'read_plan', 'read_axiboard'];
const CONTENT = ['read_session', 'search_sessions', 'search_actions', 'read_activity', 'read_action', 'read_tasks'];
const START = ['start_session', 'check_request', 'wait_for_sessions', 'stop_session', 'notify_user', 'list_devices', 'send_to_devices'];
const names = (spec) =>
  toolsFor(spec)
    .map((tool) => tool.name)
    .sort();
const ids = (sessions) => sessions.map(({ sessionId }) => sessionId);

test('each level has the tools of the one before, and what was said is a choice of its own', () => {
  assert.deepEqual(names({ level: 'read', readsContent: false }), [...READ].sort());
  assert.deepEqual(names({ level: 'plan', readsContent: false }), [...READ, 'update_plan'].sort());
  assert.deepEqual(names({ level: 'start', readsContent: false }), [...READ, 'update_plan', ...START].sort());
  assert.deepEqual(names({ level: 'read', readsContent: true }), [...READ, ...CONTENT].sort());
});

test("every tool says what it takes, and one of the sessions' takes no more than it does there", () => {
  for (const tool of toolsFor({ level: 'start', readsContent: true })) {
    const { properties, required = [] } = tool.inputSchema;
    assert.ok(tool.description.length > 10 && tool.annotations, tool.name);
    for (const name of required) assert.ok(properties[name], `${tool.name}: ${name}`);
    const own = TOOLS.find(({ name }) => name === tool.name)?.inputSchema.properties;
    if (own && tool.name !== 'read_plan') for (const name of Object.keys(properties)) assert.ok(own[name], `${tool.name}: ${name}`);
  }
});

test('an app is told what it may do, and no more', () => {
  assert.doesNotMatch(instructionsFor({ level: 'read' }), /update_plan|start_session/);
  assert.match(instructionsFor({ level: 'plan' }), /update_plan/);
  assert.doesNotMatch(instructionsFor({ level: 'plan' }), /start_session/);
  assert.match(instructionsFor({ level: 'start' }), /start_session/);
});

test('the control answers for the app of the token, as it is now', async () => {
  const app = createExternalApp({ level: 'read', readsContent: false });
  const asker = { callerId: app.client.id };
  assert.deepEqual(app.control.tools(), [], 'nobody has tools without a token');
  assert.equal((await app.control.toolsFor(asker)).length, READ.length);
  assert.match(app.control.instructions(asker), /Axiboard/);
  app.change({ level: 'plan' });
  assert.equal((await app.control.toolsFor(asker)).length, READ.length + 1, 'a change holds from the next call');
  app.clients.remove(app.client.id);
  assert.deepEqual(await app.control.toolsFor(asker), []);
  assert.equal(app.control.instructions(asker), '');
  assert.equal(app.control.instructions({ callerId: null }), '');
  assert.equal(await app.refused('list_projects'), 'This app may not use Axiboard any more.');
});

test('it sees its projects, and the others are not there', async () => {
  const app = createExternalApp();
  assert.deepEqual(
    (await app.use('list_projects')).map(({ name }) => name),
    ['App'],
  );
  assert.deepEqual(ids(await app.use('list_sessions', { project: 'App' })), ['lead', 'child', 'neighbour']);
  for (const project of ['Shop', 'shop', 'Nowhere']) {
    assert.equal(await app.refused('list_sessions', { project }), `No project named "${project}".`);
    assert.equal(await app.refused('search_sessions', { project, query: 'words' }), `No project named "${project}".`);
  }
  assert.equal(await app.refused('read_session', { sessionId: 'stranger' }), 'There is no session with this id.');
  app.change({ everyProject: true, projectIds: [] });
  assert.deepEqual(
    (await app.use('list_projects')).map(({ name }) => name),
    ['App', 'Shop'],
  );
  assert.deepEqual(ids(await app.use('list_sessions', { project: 'Shop' })), ['stranger']);
});

test('a session is in the project the app shows it in: by its folder when its own is gone', async () => {
  const world = createWorld();
  addSession(world, 'moved', { project: 'gone', folder: '/Users/demo/shop' });
  const app = createExternalApp({}, { world });
  assert.equal(await app.refused('read_session', { sessionId: 'moved' }), 'There is no session with this id.');
  const listed = app.host.projects.listProjectSessions;
  // A row that a project lists, and that belongs to another by its folder.
  app.host.projects.listProjectSessions = (id, archived) => [...listed(id, archived), ...listed('gone', archived)];
  const again = createExternalApp({}, { world, given: { projects: app.host.projects } });
  assert.deepEqual(ids(await again.use('list_sessions', { project: 'App' })), ['lead', 'child', 'neighbour']);
});

test('who started a session is said only when the app may know them', async () => {
  const world = createWorld();
  const app = createExternalApp({}, { world });
  const starters = { 'of-lead': 'lead', 'of-stranger': 'stranger', 'of-me': `client:${app.client.id}`, 'of-other-app': 'client:other' };
  for (const [id, launchedBy] of Object.entries(starters)) addSession(world, id, { launchedBy });
  const sessions = await app.use('list_sessions', { project: 'App' });
  assert.deepEqual(Object.fromEntries(sessions.filter(({ sessionId }) => starters[sessionId]).map(({ sessionId, launchedBy }) => [sessionId, launchedBy])), { 'of-lead': 'lead', 'of-stranger': null, 'of-me': `client:${app.client.id}`, 'of-other-app': null });
});

test('without leave to read what was said, a title is one that was given', async () => {
  const world = createWorld();
  addSession(world, 'untitled', { title: '' });
  world.cached.get('untitled').summary = 'the first prompt';
  addSession(world, 'named', { title: '', name: 'Parser work' });
  const titles = async (spec) => Object.fromEntries((await createExternalApp(spec, { world }).use('list_sessions', { project: 'App' })).map(({ sessionId, title }) => [sessionId, title]));
  const quiet = await titles({ readsContent: false });
  assert.deepEqual([quiet.untitled, quiet.named, quiet.lead], ['Untitled', 'Parser work', 'Title of lead']);
  assert.equal((await titles({ readsContent: true })).untitled, 'the first prompt');
});

test('without leave to read what was said, the tools for it are not there', async () => {
  const app = createExternalApp({ readsContent: false });
  for (const name of CONTENT) assert.equal(await app.refused(name, { sessionId: 'lead' }), `Unknown tool: ${name}.`);
  assert.match(await app.refused('read_axiboard', { parts: ['notifications'] }), /"parts" must be/);
});

test('the plan: one project, all of them, and never one it does not see', async () => {
  const world = createWorld();
  world.plans = { app: { phases: [{ id: 'a', title: 'A', done: false }], todos: [] }, shop: { phases: [{ id: 's', title: 'S', done: false }], todos: [] } };
  const app = createExternalApp({}, { world });
  assert.deepEqual(
    (await app.use('read_plan', { project: 'App' })).phases.map(({ title }) => title),
    ['A'],
  );
  assert.deepEqual(
    (await app.use('read_plan', { everyProject: true })).map(({ project }) => project.name),
    ['App'],
  );
  assert.match(await app.refused('read_plan', { project: 'Shop' }), /No project named "Shop"/);
  assert.match(await app.refused('read_plan'), /Name one with "project"/);
});

test("a change of the plan is under the app's own id, which is no session", async () => {
  const changed = [];
  const plans = {
    read: () => ({ ok: true, phases: [], todos: [] }),
    applyOps: (...args) => {
      changed.push(args);
      return { ok: true, changed: true, ids: {}, created: [], previous: {} };
    },
  };
  const app = createExternalApp({ level: 'plan' }, { given: { plans } });
  await app.use('update_plan', { project: 'App', changes: [{ op: 'add_todo', text: 'Ship it' }] });
  assert.deepEqual([changed[0][0], changed[0].at(-1)], ['app', `client:${app.client.id}`]);
  assert.equal(await createExternalApp({ level: 'read' }).refused('update_plan', { project: 'App', changes: [] }), 'Unknown tool: update_plan.');
});

test('how Axiboard is now: only its projects, and the words only with leave', async () => {
  const world = createWorld();
  for (const id of ['neighbour', 'stranger']) world.live.get(id).attention = true;
  world.alerts = [
    { sessionId: 'neighbour', kind: 'attention', title: 'x', body: 'Allow rm?', at: 1000 },
    { sessionId: 'stranger', kind: 'attention', title: 'x', body: 'No', at: 1000 },
  ];
  const schedule = { every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null, enabled: true, paused: false, lastRunAt: null, cli: 'claude', trackId: null, sessionConfig: {} };
  world.schedules = [
    { ...schedule, id: 'n', name: 'Nightly', projectId: 'app', cwd: null, prompt: 'secret words' },
    { ...schedule, id: 's', name: 'Shop one', projectId: 'shop', cwd: null, prompt: 'x' },
  ];
  const read = async (readsContent, parts) => createExternalApp({ readsContent }, { world }).use('read_axiboard', parts && { parts });
  assert.deepEqual(
    (await read(false)).overview.map(({ project }) => project),
    ['App'],
  );
  const quiet = await read(false, ['waiting', 'schedules', 'waiting']);
  assert.deepEqual(ids(quiet.waiting), ['neighbour']);
  assert.deepEqual(
    quiet.schedules.map(({ name }) => name),
    ['Nightly'],
  );
  assert.doesNotMatch(JSON.stringify(quiet), /Allow rm|secret words|inOtherProjects/);
  const full = await read(true, ['waiting', 'schedules', 'notifications']);
  assert.deepEqual([full.waiting[0].asks, full.schedules[0].prompt, full.notifications], ['Allow rm?', 'secret words', []]);
});

test("a session's folder is told unless it is nearest to a project it does not see", async () => {
  const world = createWorld();
  const [{ root: app }, { root: shop }] = world.projects;
  world.projects.push({ id: 'inner', name: 'Inner', root: `${app}/inner`, status: 'active' });
  world.folders.shop = [{ path: `${app}/shared`, mode: 'in-place' }];
  world.folders.app.push({ path: `${app}/shared`, mode: 'in-place' });
  const folders = { own: `${app}/src`, both: `${app}/shared/x`, nobody: '/Users/demo/loose', hidden: `${shop}/client`, nested: `${app}/inner/x` };
  for (const [id, folder] of Object.entries(folders)) addSession(world, id, { folder });
  const rows = await createExternalApp({}, { world }).use('list_sessions', { project: 'App' });
  const told = Object.fromEntries(rows.map(({ sessionId, folder }) => [sessionId, folder]));
  assert.deepEqual(
    Object.keys(folders).map((id) => told[id]),
    [folders.own, folders.both, folders.nobody, null, null],
  );
});

test('the tasks that run are counted only in its projects', async () => {
  const world = createWorld();
  const [app, shop] = world.projects.filter(({ id }) => id === 'app' || id === 'shop');
  world.tasks = [app, app, shop].map(({ root }) => ({ projectPath: root, label: 'dev' }));
  const { overview } = await createExternalApp({}, { world }).use('read_axiboard', { parts: ['overview'] });
  assert.deepEqual(
    overview.map(({ project, runningTasks }) => [project, runningTasks]),
    [['App', 2]],
  );
});

test('a session that waits without saying what for is listed too', async () => {
  const world = createWorld();
  world.live.get('neighbour').attention = true;
  const [waiting] = (await createExternalApp({}, { world }).use('read_axiboard', { parts: ['waiting'] })).waiting;
  assert.deepEqual([waiting.sessionId, 'asks' in waiting], ['neighbour', false]);
});

test("the quotas: without the account's name, asked once a minute, and a part that fails says so alone", async () => {
  const world = createWorld();
  const app = createExternalApp({}, { world });
  assert.deepEqual(await app.use('read_axiboard', { parts: ['overview', 'quota'] }), { overview: [{ project: 'App', projectId: 'app', openSessions: 3 }], quota: { problem: 'Axiboard could not read this now.' } });
  assert.match(String(world.errors[0]), /could not read "quota"/);
  world.handlers['get-claude-accounts'] = {
    current: 'a',
    accounts: [
      { id: 'a', label: 'me@example.com' },
      { id: 'b', label: 'Work' },
    ],
  };
  world.handlers['get-usage'] = null;
  world.handlers['get-codex-usage'] = null;
  world.asked = [];
  const { quota } = await app.use('read_axiboard', { parts: ['quota'] });
  assert.deepEqual(Object.keys(quota), ['claude', 'codex']);
  assert.doesNotMatch(JSON.stringify(quota), /example\.com/);
  await app.use('read_axiboard', { parts: ['quota'] });
  assert.equal(world.asked.filter(([channel]) => channel === 'get-usage').length, 1);
});

test('an answer about the quotas that fails late does not take away a newer one', async () => {
  const quotas = new QuotaReads();
  let fail;
  const slow = quotas.read(
    0,
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  const newer = quotas.read(60_000, async () => 'newer');
  fail(new Error('late'));
  await assert.rejects(slow, /late/);
  assert.equal(await quotas.read(60_001, async () => 'asked again'), 'newer');
  assert.equal(await newer, 'newer');
});

test('what was said: a session, words in it, and what the agents did', async () => {
  const world = createWorld();
  world.messages.neighbour = [{ role: 'user', text: 'hello' }];
  const asked = [];
  world.found = (query) => {
    asked.push(query);
    return [{ id: 'neighbour', text: '…hello…' }, { id: 'child' }];
  };
  const app = createExternalApp({}, { world });
  assert.deepEqual(await app.use('read_session', { sessionId: 'neighbour' }), [{ role: 'user', text: 'hello' }]);
  const found = await app.use('search_sessions', { query: ' hello ' });
  assert.deepEqual(
    found.map(({ sessionId, text }) => [sessionId, text]),
    [
      ['neighbour', '…hello…'],
      ['child', undefined],
    ],
  );
  await app.use('search_sessions', { query: 'hello', project: 'App' });
  assert.deepEqual(
    asked.map(({ query, sessionIds }) => [query, sessionIds]),
    [
      ['hello', ['lead', 'child', 'neighbour']],
      ['hello', ['lead', 'child', 'neighbour']],
    ],
    'only among those it may read',
  );
  assert.match(await app.refused('search_sessions', { query: '  a  ' }), /3 to 200 characters/);
  assert.equal(await app.refused('search_actions'), 'Name a "project" or a "sessionId".');
  assert.equal(await app.refused('read_activity'), 'Name a "project" or a "sessionId".');
  assert.deepEqual((await app.use('search_actions', { project: 'App' })).actions, []);
  assert.equal((await app.use('read_activity', { sessionId: 'lead' })).totals.actions, 0);
  assert.match(await app.refused('read_action', { id: 1 }), /no action with this id/);
  assert.deepEqual(await app.use('read_tasks', { project: 'App' }), { project: 'App', tasks: [] });
});

test('a notification has the name of the app, and a title', async () => {
  const sent = [];
  const answers = [{ id: 1 }, { error: 'Too many.' }];
  const app = createExternalApp(
    {},
    {
      given: {
        notify: (...args) => {
          sent.push(args);
          return answers.shift();
        },
      },
    },
  );
  assert.deepEqual(await app.use('notify_user', { title: ' Build \n done ', message: ' All green ' }), { notified: true });
  assert.deepEqual(sent, [[`client:${app.client.id}`, { kind: 'agent', title: 'Build done', body: 'All green' }]]);
  assert.equal(await app.refused('notify_user', { title: 'Again' }), 'Too many.');
  assert.equal(await app.refused('notify_user', { title: '  ' }), '"title" must not be blank.');
});

test('the log says who called what, never with what', async () => {
  const app = createExternalApp();
  await app.use('list_sessions', { project: 'App' });
  await app.refused('rm -rf /');
  await app.refused('list_sessions', { project: 'Secret name' });
  assert.deepEqual(app.logged, ['[external] "Claude web" called list_sessions: done', '[external] "Claude web" called an unknown tool: refused', '[external] "Claude web" called list_sessions: refused']);
});

test('a wrong argument, and a fault of the app, are refused in words', async () => {
  const app = createExternalApp(
    {},
    {
      given: {
        readTail: async () => {
          throw new Error('disk');
        },
      },
    },
  );
  assert.match(await app.refused('list_sessions', { project: 5 }), /"project"/);
  const error = await app.refused('read_session', { sessionId: 'lead' });
  assert.doesNotMatch(error, /disk/);
  assert.match(String(app.world.errors[0]), /call failed:,read_session,Error: disk/);
});
