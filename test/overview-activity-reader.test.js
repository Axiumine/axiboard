// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of the Activity and Node Knowledge widgets, put together as the app does (src/main/app/overview-activity-wiring.ts)
// on a small index and with a stand-in for codebase-memory-mcp, and read through the hub: one count for the eight widgets
// (overview/readers/activity.ts), and how the graphs are and what they say (overview/readers/knowledge.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { at, call, commit, plain, result, usage } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { hubOf, NOW, PROJECT, SourceError } = require('../testing/overview-reader-rig');
const paths = require('../testing/paths');

const { ActivityService } = require(paths.file('src/main/activity/service'));
const { countActivity } = require(paths.file('src/main/activity/counts'));
const { activityReaders } = require(paths.file('src/main/app/overview-activity-wiring'));
const { activityReader } = require(paths.file('src/main/overview/readers/activity'));

const flush = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** The three readers in a hub: `answers` are those of the handlers of the graphs. */
function rig(answers = {}) {
  const database = memoryDatabase();
  const db = { listProjects: () => [{ id: 'p1', root: PROJECT.root }], getAllMeta: () => new Map(), getMeta: () => null, getCachedSessionInfo: () => null, getProject: () => ({ claudeConfigDir: null }) };
  const counted = [];
  const asked = [];
  const sinks = [];
  const activity = new ActivityService({
    database,
    db,
    todosOf: () => [],
    progress: () => null,
    count: async (ask) => {
      counted.push(ask);
      return countActivity(database, ask);
    },
  });
  const claudeAccounts = { lastUsedIn: () => 'default', configFile: () => '/nowhere/.claude.json', settingsFile: () => '/nowhere/settings.json' };
  const readers = activityReaders({ activity, db, claudeAccounts, env: { ANTHROPIC_AUTH_TOKEN: 'made-up' }, addSink: (sink) => sinks.push(sink) }, async (channel, ...args) => {
    asked.push([channel, ...args]);
    return answers[channel](...args);
  });
  const made = hubOf(readers, {
    ask: (channel, ...args) => {
      asked.push([channel, ...args]);
      return answers[channel](...args);
    },
  });
  const tell = (channel, ...args) => {
    for (const sink of [...sinks, (name, all) => made.hub.hear(name, all)]) sink(channel, args);
  };
  return { ...made, activity, counted, asked, tell };
}

function work(store) {
  commit(store, { sessionId: 'c1', projectPath: PROJECT.root, title: 'One' }, [...[1, 2, 3, 4].flatMap((n) => [call(`a${n}`, at(15, 10, n), 'Bash', 'npm test'), result(`a${n}`, at(15, 10, n, 5), 'error')]), usage(at(15), 'claude-opus-4-5', { input: 1_000_000 })]);
  commit(store, { sessionId: 'o1', cli: 'opencode', projectPath: PROJECT.root, title: 'Two' }, [call('b', at(16), 'Read', '/w/app/a.ts'), usage(at(16), 'glm', { input: 5 }, { costUsd: 2 })]);
}

test('the eight widgets of the activity are one count, kept ten minutes and left alone fifteen seconds after an event', async () => {
  const { activity, counted, read, clock, tell } = rig();
  work(activity.store);
  const answers = await Promise.all(Array.from({ length: 8 }, () => read('activity')));
  assert.equal(counted.length, 1);
  assert.equal(answers[0].message, undefined);
  const { value } = plain(answers[0]);
  assert.deepEqual(value.totals, { sessions: 2, actions: 5, errors: 4, agents: 0 });
  assert.deepEqual(value.tools, [
    { tool: 'Bash', count: 4, errors: 4 },
    { tool: 'Read', count: 1, errors: 0 },
  ]);
  assert.deepEqual(value.commands, [{ target: 'npm test', count: 4, errors: 4, sessions: 1 }]);
  const { week, parts } = value.costs.weeks.at(-1);
  assert.deepEqual(
    [week, parts.map(({ cli, usd, billing }) => [cli, usd, billing])],
    [
      '2026-12-14',
      [
        ['claude', 5, 'api'],
        ['opencode', 2, 'own'],
      ],
    ],
  );
  assert.deepEqual(
    value.costs.sessions.map(({ title, billing }) => [title, billing]),
    [
      ['One', 'api'],
      ['Two', 'own'],
    ],
  );
  assert.deepEqual(
    value.costs.models.map(({ model, billing }) => [model, billing]),
    [
      ['claude-opus-4-5', 'api'],
      ['glm', 'own'],
    ],
  );
  assert.deepEqual(value.signals, [{ kind: 'retried', subject: 'npm test', count: 3, sessions: 1, errors: 3 }]);
  tell('activity-changed', 'p1');
  clock.now += 14_999;
  await read('activity');
  assert.equal(counted.length, 1, 'while a session works it changes every few seconds');
  clock.now += 1;
  await read('activity');
  assert.equal(counted.length, 2);
  clock.now += 10 * 60_000 - 1;
  await read('activity');
  assert.equal(counted.length, 2);
  clock.now += 1;
  await read('activity');
  assert.equal(counted.length, 3, 'the last 30 days begin later all the time');
});

test('with the activity off there is nothing to count, and with a part of it off that part says so', async () => {
  const { activity, counted, read, clock, tell } = rig();
  work(activity.store);
  for (const use of ['cost', 'review']) activity.saveSetting('p1', use, 'off');
  const { value } = await read('activity');
  assert.deepEqual([value.costs, value.signals, value.reviews, value.totals.actions], [null, null, null, 5]);
  activity.saveSetting('p1', 'index', 'off');
  tell('activity-changed', 'p1');
  clock.now += 15_000;
  const off = await read('activity');
  assert.equal(off.state, 'off');
  assert.match(off.text, /[Aa]ctivity/);
  assert.equal(typeof off.act.label, 'string');
  assert.equal(counted.length, 1);
});

test('a count that fails is an error with what there was before, and how a CLI is paid for is asked once for all its costs', async () => {
  const asked = [];
  const claude = { cli: 'claude', usd: 1, unpriced: [] };
  const found = {
    progress: null,
    totals: {},
    tools: [],
    commands: [],
    signals: null,
    reviews: null,
    costs: {
      weeks: [
        { week: 'w1', costs: [claude] },
        { week: 'w2', costs: [claude] },
      ],
      models: [{ model: 'm', ...claude }],
      sessions: [],
      total: 0,
    },
  };
  let isBroken = false;
  const summary = async () => {
    if (isBroken) throw new Error('Indexer closed');
    return found;
  };
  const reader = activityReader({
    summary,
    billingOf: async (...args) => {
      asked.push(args);
      return 'plan';
    },
  });
  const { read, clock } = hubOf({ activity: reader });
  const first = await read('activity');
  assert.deepEqual(
    first.value.costs.weeks.map(({ parts }) => parts[0].billing),
    ['plan', 'plan'],
  );
  assert.deepEqual(asked, [['claude', PROJECT]]);
  isBroken = true;
  clock.now += 10 * 60_000;
  assert.deepEqual(await read('activity'), { state: 'error', message: 'Indexer closed', last: { value: first.value, readAt: NOW } });
});

const FOUND = { found: { path: '/bin/codebase-memory-mcp', version: '0.9.0', ok: true }, minimum: '0.9.0' };
const folder = (path, more = {}) => ({ path, mode: 'attached', name: `graph-${path}`, indexed: true, index: { nodes: 10, edges: 20, indexed_at: '2026-12-15T10:00:00Z' }, ...more });
const architecture = (called, language = 'TypeScript') => ({
  hotspots: {
    cols: ['qn', 'fan_in'],
    rows: [
      [called, 7],
      ['odd', null],
    ],
  },
  languages: { cols: ['language', 'files'], rows: [[language, 12]] },
});

/** The graphs with what the program says: `status` may be changed between two reads. */
function graphs(status, { settings = { enabled: true }, query = () => architecture('main') } = {}) {
  const now = { status };
  const made = rig({
    'get-knowledge-settings': () => ({ settings }),
    'get-knowledge-status': () => now.status,
    'knowledge-query': (_project, path, tool, args) => query(path, tool, args),
  });
  const again = () => made.tell('knowledge-changed', { projectId: 'p1' });
  const count = (name) => made.asked.filter(([channel]) => channel === name).length;
  return { ...made, now, again, count };
}

test('the graphs: how each folder is, with its job, and one the program says nothing of', async () => {
  const { read, count } = graphs({
    binary: FOUND,
    folders: [
      folder('/w/app', { mode: 'project', index: { nodes: 5, edges: 9, indexed_at: '2026-12-15T10:00:00Z' } }),
      folder('/w/docs', { indexed: false, index: null, job: { state: 'running', kind: 'index' } }),
      folder('/w/lib', { index: null, error: 'no such graph', job: { state: 'failed', error: 'boom' } }),
      folder('/w/old', { index: null }),
    ],
  });
  const [{ state, value }] = await Promise.all([read('graphs'), read('architecture')]);
  assert.equal(state, 'ready');
  assert.deepEqual(
    value.folders.map(({ name, job, unread }) => [name, job, unread]),
    [
      ['Project folder', null, undefined],
      ['docs', { state: 'running', kind: 'index' }, undefined],
      ['lib', { state: 'failed', error: 'boom' }, 'no such graph'],
      ['old', null, 'codebase-memory-mcp did not say how it is.'],
    ],
  );
  assert.deepEqual([value.folders[0].graph.nodes, value.folders[0].graph.links, value.folders[1].graph, value.folders[2].graph], [5, 9, null, null]);
  assert.equal(count('get-knowledge-status'), 1, 'the two sources ask how they are together');
});

test('a project that never used the graphs has its folders without one, and starts nothing', async () => {
  const { read, count } = graphs(null, { settings: {} });
  const { value } = await read('graphs');
  assert.deepEqual(value.folders, [
    { path: '/w/app', name: 'Project folder', graph: null, job: null },
    { path: '/w/docs', name: 'docs', graph: null, job: null },
  ]);
  assert.deepEqual((await read('architecture')).value, { folders: [], unread: [] });
  assert.equal(count('get-knowledge-status'), 0);
  const none = graphs({ binary: FOUND });
  assert.deepEqual((await none.read('graphs')).value, { folders: [] }, 'the program names no folder');
});

test('without the program, or with one that is too old, the card says which; with one that keeps crashing it is an error', async () => {
  for (const [binary, text] of [
    [{ found: null }, /needs codebase-memory-mcp/],
    [undefined, /needs codebase-memory-mcp/],
    [{ found: { path: '/x', version: '0.1.0', ok: false }, minimum: '0.9.0' }, /0\.1\.0 is too old/],
  ]) {
    const { read } = graphs({ binary, folders: [folder('/w/app')] });
    for (const source of ['graphs', 'architecture']) {
      const answer = await read(source);
      assert.equal(answer.state, 'missing');
      assert.match(answer.text, text);
      assert.deepEqual(answer.act.action, { op: 'open-tab', tab: 'knowledge' });
    }
  }
  const { read, now, again } = graphs({ binary: FOUND, folders: [folder('/w/app')] });
  const { value } = await read('graphs');
  now.status = { client: { halted: true, error: 'exit code 139' } };
  again();
  const failed = await read('graphs');
  assert.match(failed.message, /keeps stopping: it can be started again in Node Knowledge\. exit code 139/);
  assert.deepEqual(failed.last.value, value, 'what was read before stays in sight');
});

test('what the graphs say: each graph once, no copy of a worktree, and only a folder that was indexed again is asked again', async () => {
  const said = [];
  const status = {
    binary: FOUND,
    folders: [
      folder('/w/app', { mode: 'project' }),
      folder('/w/app-fix', { mode: 'worktree', sourcePath: '/w/app/' }),
      folder('/w/other-fix', { mode: 'worktree', sourcePath: '/w/other' }),
      folder('/w/app/', { name: 'graph-/w/app' }),
      folder('/w/docs'),
      folder('/w/none', { indexed: false }),
      folder('/w/bare', { name: undefined, index: undefined }),
    ],
  };
  const { read, now, again } = graphs(status, {
    query: (path, tool, args) => {
      said.push([path, tool, args]);
      return path === '/w/bare' ? {} : architecture(`run ${said.length}`);
    },
  });
  const { value } = await read('architecture');
  assert.deepEqual(
    value.folders.map(({ path }) => path),
    ['/w/app', '/w/other-fix', '/w/docs', '/w/bare'],
  );
  assert.deepEqual(value.folders[0], {
    path: '/w/app',
    name: 'Project folder',
    of: 'graph-/w/app 2026-12-15T10:00:00Z',
    languages: [{ language: 'TypeScript', files: 12 }],
    called: [
      { name: 'run 1', callers: 7 },
      { name: 'odd', callers: 0 },
    ],
  });
  assert.deepEqual([value.folders[3].languages, value.folders[3].called], [[], []], 'a graph that says nothing of them');
  assert.deepEqual([said[0], said.length], [['/w/app', 'get_architecture', { aspects: ['overview'] }], 4]);
  now.status = { ...status, folders: status.folders.map((one) => (one.path === '/w/docs' ? { ...one, index: { indexed_at: '2026-12-16T11:00:00Z' } } : one)) };
  again();
  const second = await read('architecture');
  assert.deepEqual(
    said.slice(4).map(([path]) => path),
    ['/w/docs'],
  );
  assert.deepEqual(second.value.folders[0], value.folders[0]);
});

test('a graph that cannot be read keeps what it said, and says why; when none can, the source fails', async () => {
  const broken = new Set(['/w/docs']);
  const query = (path) => {
    if (broken.has(path)) throw new SourceError(`${path} timed out`);
    return architecture('main');
  };
  const status = (day = 15) => ({ binary: FOUND, folders: ['/w/app', '/w/docs'].map((path) => folder(path, { index: { indexed_at: `2026-12-${day}T10:00:00Z` } })) });
  const { read, now, again, clock, count } = graphs(status(), { query });
  const first = await read('architecture');
  assert.deepEqual([first.value.folders.map(({ path }) => path), first.value.unread], [['/w/app'], [{ path: '/w/docs', name: 'docs', message: '/w/docs timed out' }]]);
  clock.now += 60_000;
  broken.clear();
  const second = await read('architecture');
  assert.deepEqual([second.value.folders.length, second.value.unread.length, count('knowledge-query')], [2, 0, 3], 'it is tried again in a minute, and that one alone');
  broken.add('/w/docs');
  now.status = status(16);
  again();
  const third = await read('architecture');
  assert.deepEqual(
    third.value.folders.map(({ of }) => of),
    ['graph-/w/app 2026-12-16T10:00:00Z', 'graph-/w/docs 2026-12-15T10:00:00Z'],
  );
  assert.equal(third.value.unread.length, 1);
  broken.add('/w/app');
  now.status = status(17);
  again();
  await flush();
  const none = await read('architecture');
  assert.equal(none.state, 'error');
  assert.match(none.message, /timed out/);
  assert.deepEqual(none.last.value, third.value);
});
