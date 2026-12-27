// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity of a project for whoever shows it (src/main/activity/service.ts)
// and the review of the harness (src/main/activity/review.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { at, by, call, commit, plain, result, usage } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { ActivityService, rangeOf, reviewMark } = require(paths.file('src/main/activity/service'));
const { reviewPrompt, startReview } = require(paths.file('src/main/activity/review'));

const APP = '/Users/demo/app';
const SHOP = '/Users/demo/shop';

/** Two projects, and what the app knows of the sessions. */
function setup({ todos = [], progress = null } = {}) {
  const meta = new Map();
  const cached = new Map();
  const asked = [];
  const db = {
    listProjects: () => [
      { id: 'p-app', root: APP },
      { id: 'p-shop', root: SHOP },
    ],
    getAllMeta: () => meta,
    getMeta: (id) => meta.get(id) ?? null,
    getCachedSessionInfo: (id) => cached.get(id) ?? null,
  };
  const service = new ActivityService({
    database: memoryDatabase(),
    db,
    progress: () => progress,
    todosOf: (projectId) => {
      asked.push(projectId);
      return todos;
    },
  });
  const seed = (sessionId, projectPath, events, extra = {}) => commit(service.store, { sessionId, projectPath, title: `Read ${sessionId}`, ...extra }, events);
  return { service, meta, cached, seed, asked };
}

test('the sessions of a project are those filed under it or run in its folder', () => {
  const { service, meta, seed } = setup();
  seed('s1', `${APP}/src`, [call('a', at(1), 'Bash', 'ls')]);
  seed('s2', '/Users/demo/elsewhere', [call('b', at(1), 'Bash', 'ls')]);
  seed('s3', SHOP, [call('c', at(1), 'Bash', 'ls')]);
  meta.set('s2', { projectId: 'p-app' });
  assert.deepEqual(
    service
      .sessionsOf('p-app')
      .map(({ sessionId }) => sessionId)
      .sort(),
    ['s1', 's2'],
  );
  assert.deepEqual(
    service.sessionsOf('p-shop').map(({ sessionId }) => sessionId),
    ['s3'],
  );
  assert.deepEqual(service.sessionsOf('p-none'), []);
});

test('the title of a session is the newest name it has, or the one it had when it was read', () => {
  const { service, meta, cached } = setup();
  const titleOf = () => service.titleOf({ sessionId: 's1', title: 'When read' });
  assert.equal(titleOf(), 'When read');
  cached.set('s1', { customTitle: null, aiTitle: null, summary: 'A summary' });
  assert.equal(titleOf(), 'A summary');
  cached.set('s1', { customTitle: null, aiTitle: 'By the AI', summary: 'A summary' });
  assert.equal(titleOf(), 'By the AI');
  cached.set('s1', { customTitle: 'Chosen', aiTitle: 'By the AI' });
  assert.equal(titleOf(), 'Chosen');
  meta.set('s1', { name: 'Named by the user' });
  assert.equal(titleOf(), 'Named by the user');
  assert.equal(service.titleOf({ sessionId: 'other', title: null }), 'Untitled');
});

test("the settings are the store's; turning the index off deletes what is kept of the project's sessions", () => {
  const { service, seed } = setup();
  seed('s1', APP, [call('a', at(1), 'Bash', 'ls')]);
  seed('s2', SHOP, [call('b', at(1), 'Bash', 'ls')]);
  assert.deepEqual(service.settings('p-app'), { index: true, cost: true, output: true, view: true, review: true, memory: false });
  assert.deepEqual(service.saveSetting('p-app', 'cost', 'off'), { index: true, cost: false, output: true, view: true, review: true, memory: false });
  assert.equal(service.queries.totals({ sessionIds: ['s1', 's2'] }).actions, 2);
  service.store.addReview({ id: 'r1', projectId: 'p-app', sessionId: 'rs1', at: at(1), scope: { sessionIds: ['s1'], until: at(2) } });
  service.store.addReview({ id: 'r2', projectId: 'p-shop', sessionId: 'rs2', at: at(1), scope: { sessionIds: ['s2'], until: at(2) } });
  assert.equal(service.saveSetting('p-app', 'index', 'off').index, false);
  assert.deepEqual(service.sessionsOf('p-app'), []);
  // Its reviews go too, and with them the right to read what they were given.
  assert.deepEqual(service.reviews('p-app'), []);
  assert.deepEqual(service.store.reviewed('rs1'), []);
  assert.deepEqual(service.store.reviewed('rs2'), ['s2']);
  assert.deepEqual(
    service.sessionsOf('p-shop').map(({ sessionId }) => sessionId),
    ['s2'],
  );
  assert.equal(service.saveSetting('p-app', 'index', 'on').index, true);
  assert.equal(service.sessionsOf('p-app').length, 0);
});

function busyProject(extra) {
  const world = setup(extra);
  world.seed('s1', APP, [call('a', at(1, 10), 'Bash', 'npm test'), result('a', at(1, 10, 0, 2), 'error'), by('sub1', call('b', at(1, 10, 1), 'Read', '/Users/demo/app/a.ts')), result('b', at(1, 10, 1, 1)), usage(at(1, 10), 'claude-opus-4-5', { input: 1_000_000 })]);
  world.seed('s2', `${APP}/src`, [call('c', at(8, 9), 'Bash', 'npm test'), result('c', at(8, 9, 0, 3))], { cli: 'codex' });
  world.seed('s3', SHOP, [call('d', at(2), 'Bash', 'ls')]);
  world.cached.set('s2', { aiTitle: 'A newer title' });
  return world;
}

test('the overview is everything the tab shows, only of the project', async () => {
  const { service } = busyProject({ progress: { done: 3, total: 40 } });
  const overview = plain(await service.overview('p-app'));
  assert.deepEqual(overview.settings, { index: true, cost: true, output: true, view: true, review: true, memory: false });
  assert.deepEqual(overview.progress, { done: 3, total: 40 });
  assert.deepEqual(overview.totals, { sessions: 2, actions: 3, errors: 1, agents: 1 });
  assert.deepEqual(
    overview.tools.map(({ tool, count }) => [tool, count]),
    [
      ['Bash', 2],
      ['Read', 1],
    ],
  );
  assert.deepEqual(overview.commands, [{ target: 'npm test', count: 2, errors: 1, sessions: 2 }]);
  assert.deepEqual(
    overview.sessions.map(({ sessionId, cli, title }) => [sessionId, cli, title]),
    [
      ['s2', 'codex', 'A newer title'],
      ['s1', 'claude', 'Read s1'],
    ],
  );
  assert.equal(overview.sessions[1].usage[0].model, 'claude-opus-4-5');
  assert.deepEqual(overview.sessions[0].usage, []);
  assert.equal(overview.usage[0].costUsd, 5);
  assert.deepEqual(
    overview.weeks.map(({ week }) => week),
    ['2026-11-30'],
  );
  assert.deepEqual(overview.signals, []);
  assert.deepEqual(overview.reviews, []);
});

test('the overview from a day on leaves out what came before', async () => {
  const { service } = busyProject();
  const overview = await service.overview('p-app', { since: at(5) });
  assert.equal(overview.totals.actions, 1);
  assert.deepEqual(
    overview.sessions.map(({ sessionId }) => sessionId),
    ['s2'],
  );
});

test('a project that does not show costs or the review has neither in its overview', async () => {
  const { service } = busyProject({ todos: [{ id: 't', text: 'x', done: false }] });
  service.saveSetting('p-app', 'cost', 'off');
  service.saveSetting('p-app', 'review', 'off');
  const overview = await service.overview('p-app');
  assert.deepEqual([overview.usage, overview.weeks, overview.signals, overview.reviews], [[], [], [], []]);
  assert.deepEqual(
    overview.sessions.map(({ usage: used }) => used),
    [[], []],
  );
  assert.equal(overview.totals.actions, 3);
});

test('the overview tells the signals, a kind at a time', async () => {
  const { service, seed } = setup();
  seed(
    's1',
    APP,
    Array.from({ length: 10 }, (_, i) => call(`r${i}`, at(1, 10, i), 'Read', '/Users/demo/app/CLAUDE.md')),
  );
  const { signals } = await service.overview('p-app');
  assert.deepEqual(
    signals.map(({ kind, subject, count }) => [kind, subject, count]),
    [['reread-file', '/Users/demo/app/CLAUDE.md', 10]],
  );
});

test('a search looks only into the sessions of the project', () => {
  const { service } = busyProject();
  assert.equal(service.search('p-app', { text: 'npm' }).actions.length, 2);
  assert.equal(service.search('p-shop', { text: 'npm' }).actions.length, 0);
  assert.equal(service.search('p-app', { sessionId: 's3' }).actions.length, 0);
});

test('a session that is in the range and not among the known ones is a Claude Code one with the title it has', () => {
  const { service, seed } = setup();
  seed('s1', APP, [call('a', at(1), 'Bash', 'ls')]);
  const [row] = service.sessionRows([], { sessionIds: ['s1'] }, { limit: 10, hasCost: false });
  assert.deepEqual([row.cli, row.title, row.usage], ['claude', 'Untitled', []]);
});

test('the range has its end only when one was given', () => {
  assert.deepEqual(rangeOf(['a'], {}), { sessionIds: ['a'] });
  assert.deepEqual(rangeOf(['a'], { since: 's', until: 'u' }), { sessionIds: ['a'], since: 's', until: 'u' });
});

test('a page of a search has the title each of its sessions has now', () => {
  const { service, seed } = setup();
  seed('found', APP, [call('f', at(1), 'Bash', 'make found')]);
  seed('other', APP, [call('o', at(1), 'Bash', 'ls')]);
  const page = service.search('p-app', { text: 'found' });
  assert.deepEqual(page.titles, { found: 'Read found' });
  assert.deepEqual(service.search('p-app', { text: 'nothing like it' }).titles, {});
});

test('the reviews of a project come with the todos that carry their mark, without it', () => {
  const todos = [
    { id: 't1', text: `Write a script for the build (review r1)`, done: false },
    { id: 't2', text: `Add a line to CLAUDE.md (review r1) `, done: true },
    { id: 't3', text: 'Another review (review r2)', done: false },
    { id: 't4', text: 'Not from a review', done: false },
  ];
  const { service, asked } = setup({ todos });
  assert.deepEqual(service.reviews('p-app'), []);
  assert.deepEqual(asked, []);
  const scope = (sessionIds) => ({ sessionIds, until: at(1) });
  service.store.addReview({ id: 'r1', projectId: 'p-app', sessionId: 'rs1', at: at(1), scope: scope(['a', 'b', 'c']) });
  service.store.addReview({ id: 'r2', projectId: 'p-app', sessionId: 'rs2', at: at(2), scope: scope(['a']) });
  service.store.addReview({ id: 'r3', projectId: 'p-app', sessionId: 'rs3', at: at(3), scope: scope([]) });
  assert.deepEqual(service.reviews('p-app'), [
    { id: 'r3', sessionId: 'rs3', at: at(3), sessions: 0, todos: [] },
    { id: 'r2', sessionId: 'rs2', at: at(2), sessions: 1, todos: [{ id: 't3', text: 'Another review', done: false }] },
    {
      id: 'r1',
      sessionId: 'rs1',
      at: at(1),
      sessions: 3,
      todos: [
        { id: 't1', text: 'Write a script for the build', done: false },
        { id: 't2', text: 'Add a line to CLAUDE.md', done: true },
      ],
    },
  ]);
  assert.equal(reviewMark('abc'), '(review abc)');
});

// --- Starting a review ---

function reviewRig({ placeError, agentSessions = true, launched = { sessionId: 'new-session' }, sessions = 3 } = {}) {
  const world = setup();
  for (let i = 1; i <= sessions; i++) world.seed(`s${String(i).padStart(2, '0')}`, APP, [call(`c${i}`, at(1, 10, i), 'Bash', 'ls')]);
  const launches = [];
  const deps = {
    service: world.service,
    launcher: {
      launch: async (request) => {
        launches.push(request);
        return launched;
      },
    },
    placeOf: () => (placeError ? { target: { projectPath: APP }, error: placeError } : { target: { projectPath: APP } }),
    settingsFor: (folder) => ({ agentSessions, folder }),
    now: () => new Date(Date.UTC(2026, 11, 20, 12, 0, 0)),
    newId: () => 'rev12345',
  };
  return { ...world, deps, launches };
}

test('a review starts a session with what it may read, and remembers it', async () => {
  const { deps, launches, service } = reviewRig();
  assert.deepEqual(await startReview(deps, 'p-app'), { sessionId: 'new-session' });
  assert.equal(launches.length, 1);
  const [request] = launches;
  assert.deepEqual({ ...request, initialPrompt: undefined }, { mode: 'new', projectPath: APP, projectId: 'p-app', trackId: null, initialPrompt: undefined });
  assert.match(request.initialPrompt, /these 3 sessions/);
  assert.match(request.initialPrompt, /after 2026-12-20T12:00:00.000Z/);
  assert.match(request.initialPrompt, /\(review rev12345\)/);
  for (const id of ['s01', 's02', 's03']) assert.ok(request.initialPrompt.includes(`- ${id}`));
  const [saved] = service.store.reviews('p-app');
  assert.deepEqual(saved, { id: 'rev12345', projectId: 'p-app', sessionId: 'new-session', at: '2026-12-20T12:00:00.000Z', scope: { sessionIds: saved.scope.sessionIds, until: '2026-12-20T12:00:00.000Z' } });
  assert.deepEqual([...saved.scope.sessionIds].sort(), ['s01', 's02', 's03']);
  assert.deepEqual([...service.store.reviewed('new-session')].sort(), ['s01', 's02', 's03']);
});

test('a review reads the twenty most recent sessions, and none that came after it started', async () => {
  const { deps, service } = reviewRig({ sessions: 25 });
  await startReview(deps, 'p-app');
  const { sessionIds } = service.store.reviews('p-app')[0].scope;
  assert.equal(sessionIds.length, 20);
  assert.ok(!sessionIds.includes('s01') && sessionIds.includes('s25'));
  const later = reviewRig();
  later.seed('late', APP, [call('z', '2026-12-21T09:00:00.000Z', 'Bash', 'ls')]);
  await startReview(later.deps, 'p-app');
  assert.ok(!later.service.store.reviews('p-app')[0].scope.sessionIds.includes('late'));
});

test('a review does not start when it is off, when there is no place or no tools, or nothing to read', async () => {
  const off = reviewRig();
  off.service.saveSetting('p-app', 'review', 'off');
  assert.match((await startReview(off.deps, 'p-app')).error, /Turn on the review/);
  const noIndex = reviewRig();
  noIndex.service.store.saveSetting('p-app', 'index', 'off');
  assert.match((await startReview(noIndex.deps, 'p-app')).error, /Turn on the review/);
  assert.deepEqual(await startReview(reviewRig({ placeError: 'No folder.' }).deps, 'p-app'), { error: 'No folder.' });
  assert.match((await startReview(reviewRig({ agentSessions: false }).deps, 'p-app')).error, /tools are turned off/);
  const none = reviewRig({ sessions: 0 });
  assert.match((await startReview(none.deps, 'p-app')).error, /nothing to review yet/);
  assert.equal(none.launches.length, 0);
});

test('a review that could not be launched says why, and is not remembered', async () => {
  const failed = reviewRig({ launched: { error: 'No more sessions may start.' } });
  assert.deepEqual(await startReview(failed.deps, 'p-app'), { error: 'No more sessions may start.' });
  assert.deepEqual(failed.service.store.reviews('p-app'), []);
  assert.deepEqual(await startReview(reviewRig({ launched: {} }).deps, 'p-app'), { error: 'The review could not start.' });
});

test('the prompt names the sessions, the time and the mark the todos end with', () => {
  const prompt = reviewPrompt({ id: 'abc', sessionIds: ['x1', 'x2'], until: '2026-01-01T00:00:00.000Z' });
  assert.match(prompt, /these 2 sessions, and nothing they did after 2026-01-01T00:00:00.000Z/);
  assert.match(prompt, /- x1\n- x2/);
  assert.match(prompt, /End each one with \(review abc\)/);
  assert.match(prompt, /Do not change any file/);
});
