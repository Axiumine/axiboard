// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview counts of a project's activity: what it cost by CLI, by week, by model and by session
// (src/main/activity/cost-queries.ts, counts.ts), the week that starts on Monday where the computer is, and all that the
// widgets show together (summary.ts); then the same counts asked of the indexing worker, on the real database.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { activityDb, at, call, commit, plain, result, usage } = require('../testing/activity-rig');
const { file, underElectron } = require('../testing/electron-db');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { ActivityService } = require(paths.file('src/main/activity/service'));
const { CostQueries } = require(paths.file('src/main/activity/cost-queries'));
const { NOTHING_COUNTED, countActivity } = require(paths.file('src/main/activity/counts'));
const { mondayOf, summary, weekCost } = require(paths.file('src/main/activity/summary'));

const APP = '/Users/demo/app';
/** A million tokens read: 5 dollars with this model, and no known price with the other. */
const PRICED = 'claude-opus-4-5';
const UNPRICED = 'unpriced-model';
const MILLION = { input: 1_000_000 };

const zone = process.env.TZ;
afterEach(() => {
  process.env.TZ = zone;
});

/** Two sessions of Claude Code and one of Codex, over two weeks: Monday the 7th and Monday the 14th of December 2026. */
function fill(store) {
  commit(store, { sessionId: 'c1', projectPath: APP, title: 'Old title' }, [call('a', at(8), 'Bash', 'npm test'), result('a', at(8, 11), 'error'), call('b', at(8, 12), 'Bash', 'npm test'), result('b', at(8, 13)), usage(at(8), PRICED, MILLION), usage(at(13), PRICED, MILLION), usage(at(14), PRICED, MILLION)]);
  commit(store, { sessionId: 'c2', projectPath: APP, title: 'Unpriced' }, [call('c', at(15), 'Read', '/Users/demo/app/a.ts'), usage(at(15), UNPRICED, MILLION), usage(at(15), 'another-unpriced', MILLION)]);
  commit(store, { sessionId: 'x1', cli: 'codex', projectPath: APP, title: 'Codex' }, [call('d', at(16), 'Bash', 'ls'), usage(at(16), 'gpt-5.4', MILLION, { costUsd: 3 })]);
  // Free, as a model of this computer: it costs nothing, which is known.
  commit(store, { sessionId: 'o1', cli: 'opencode', projectPath: APP, title: 'Local' }, [call('e', at(16), 'Bash', 'ls'), usage(at(16), 'local-model', MILLION, { costUsd: 0 })]);
}
const ALL = ['c1', 'c2', 'x1', 'o1'];

test('what each CLI cost: an answer with no known price adds nothing, and its model is named', () => {
  const { store, queries } = activityDb();
  fill(store);
  assert.deepEqual(plain(queries.costs({ sessionIds: ALL })), [
    { cli: 'claude', usd: 15, unpriced: ['another-unpriced', UNPRICED] },
    { cli: 'codex', usd: 3, unpriced: [] },
    { cli: 'opencode', usd: 0, unpriced: [] },
  ]);
  assert.deepEqual(
    plain(queries.costs({ sessionIds: ALL, since: at(14, 0) })).map(({ usd }) => usd),
    [5, 3, 0],
  );
  assert.deepEqual(queries.costs({ sessionIds: [] }), []);
});

test('the weeks, the models and the sessions with a cost, or with one nobody knows; what is free is in none', () => {
  const { store, database } = activityDb();
  fill(store);
  const costs = new CostQueries(database);
  assert.deepEqual(plain(costs.weeks({ sessionIds: ALL })), [
    { week: '2026-12-07', cli: 'claude', usd: 10, unpriced: [] },
    { week: '2026-12-14', cli: 'claude', usd: 5, unpriced: ['another-unpriced', UNPRICED] },
    { week: '2026-12-14', cli: 'codex', usd: 3, unpriced: [] },
  ]);
  assert.deepEqual(plain(costs.models({ sessionIds: ALL })), [
    { model: PRICED, cli: 'claude', usd: 15, unpriced: [] },
    { model: 'gpt-5.4', cli: 'codex', usd: 3, unpriced: [] },
    { model: 'another-unpriced', cli: 'claude', usd: 0, unpriced: ['another-unpriced'] },
    { model: UNPRICED, cli: 'claude', usd: 0, unpriced: [UNPRICED] },
  ]);
  assert.deepEqual(plain(costs.sessions({ sessionIds: ALL }, 2)), {
    total: 3,
    sessions: [
      { sessionId: 'c1', title: 'Old title', cli: 'claude', usd: 15, unpriced: [] },
      { sessionId: 'x1', title: 'Codex', cli: 'codex', usd: 3, unpriced: [] },
    ],
  });
  assert.deepEqual(costs.sessions({ sessionIds: [] }, 5), { sessions: [], total: 0 });
});

test('the sessions that cost the most are the first of all, not of the recent ones', () => {
  const { store, database } = activityDb();
  // 150 sessions, the oldest the dearest.
  const ids = Array.from({ length: 150 }, (_, index) => `s${String(index).padStart(3, '0')}`);
  ids.forEach((sessionId, index) => commit(store, { sessionId, projectPath: APP }, [call(`a${index}`, at(1, 0, index), 'Bash', 'ls'), usage(at(1), PRICED, { input: index === 0 ? 2_000_000 : 1000 })]));
  const { costly } = countActivity(database, { sessionIds: ids, since: at(1, 0), firstWeek: at(1, 0), cost: true, review: false, output: false });
  assert.equal(costly.sessions[0].sessionId, 's000');
  assert.deepEqual([costly.sessions.length, costly.total], [30, 150]);
});

test('what is off is not counted, and the large answers are told only where the sizes are kept', () => {
  const { store, database } = activityDb();
  fill(store);
  const ask = { sessionIds: ALL, since: at(1), firstWeek: at(1) };
  const off = countActivity(database, { ...ask, cost: false, review: false, output: true });
  assert.deepEqual([off.weeks, off.models, off.costly, off.signals], [[], [], { sessions: [], total: 0 }, []]);
  assert.deepEqual(plain(off.totals), { sessions: 4, actions: 5, errors: 1, agents: 0 });
  assert.deepEqual(
    plain(off.commands).map(({ target, count }) => [target, count]),
    [
      ['ls', 2],
      ['npm test', 2],
    ],
  );
  const large = Array.from({ length: 3 }, (_, index) => [call(`l${index}`, at(17, index), 'Bash', 'big'), { ...result(`l${index}`, at(17, index, 1)), outputChars: 30_000 }]).flat();
  commit(store, { sessionId: 'c1', path: '/t/large.jsonl', projectPath: APP }, large);
  const kinds = (output) => countActivity(database, { ...ask, cost: false, review: true, output }).signals.map(({ kind }) => kind);
  assert.deepEqual([kinds(true).includes('large-output'), kinds(false).includes('large-output')], [true, false]);
});

test('Monday begins at midnight where the computer is, also in the weeks with a day of 23 or 25 hours', () => {
  const cases = [
    // zone, now, the Monday
    ['UTC', '2026-12-20T23:59:59Z', '2026-12-14T00:00:00.000Z'],
    ['UTC', '2026-12-21T00:00:00Z', '2026-12-21T00:00:00.000Z'],
    // It is already Monday in Auckland, and still Sunday in Los Angeles.
    ['Pacific/Auckland', '2026-12-20T11:30:00Z', '2026-12-20T11:00:00.000Z'],
    ['America/Los_Angeles', '2026-12-21T07:59:00Z', '2026-12-14T08:00:00.000Z'],
    // The clocks change on the Sunday: back an hour in Auckland, forward and then back in Los Angeles.
    ['Pacific/Auckland', '2026-04-05T10:00:00Z', '2026-03-29T11:00:00.000Z'],
    ['Pacific/Auckland', '2026-09-27T10:00:00Z', '2026-09-20T12:00:00.000Z'],
    ['America/Los_Angeles', '2026-03-09T05:00:00Z', '2026-03-02T08:00:00.000Z'],
    ['America/Los_Angeles', '2026-11-02T07:30:00Z', '2026-10-26T07:00:00.000Z'],
  ];
  for (const [name, now, monday] of cases) {
    process.env.TZ = name;
    assert.equal(mondayOf(new Date(now)).toISOString(), monday, `${name} ${now}`);
  }
});

function app({ progress = null, count, meta = {} } = {}) {
  const db = { listProjects: () => [{ id: 'p1', root: APP }], getAllMeta: () => new Map(), getMeta: (id) => (meta[id] ? { name: meta[id] } : null), getCachedSessionInfo: (id) => (id === 'fresh' ? { projectPath: APP } : null) };
  const database = memoryDatabase();
  const service = new ActivityService({
    database,
    db,
    todosOf: () => [{ id: 't1', text: 'Write a script (review r1)', done: true }],
    progress: () => progress,
    ...(count && { count: (ask) => count(ask, database) }),
  });
  return { service, database };
}

test('the cost of this week goes from Monday where the computer is, by CLI, and says when more is still to be read', () => {
  const answers = [at(8), '2026-12-13T11:30:00.000Z', at(14)];
  for (const [name, now, usd] of [
    // The second answer is of Monday the 14th in Auckland, and of Sunday the 13th in Los Angeles.
    ['Pacific/Auckland', '2026-12-13T12:00:00.000Z', 5],
    ['America/Los_Angeles', '2026-12-13T12:00:00.000Z', 10],
    ['Pacific/Auckland', '2026-12-14T12:00:00.000Z', 10],
    ['America/Los_Angeles', '2026-12-14T12:00:00.000Z', 5],
  ]) {
    process.env.TZ = name;
    const { service } = app();
    commit(service.store, { sessionId: 'c1', projectPath: APP }, [call('a', at(8), 'Bash', 'ls'), ...answers.filter((time) => time <= now).map((time) => usage(time, PRICED, MILLION))]);
    assert.deepEqual(plain(weekCost(service, 'p1', new Date(now))), { costs: [{ cli: 'claude', usd, unpriced: [] }], isPartial: false }, `${name} ${now}`);
  }
  assert.equal(weekCost(app({ progress: { done: 1, total: 40 } }).service, 'p1', new Date(at(16))).isPartial, true);
});

test('with the activity or its costs off, the cost of the week says which of the two is', () => {
  const { service } = app();
  service.saveSetting('p1', 'cost', 'off');
  assert.deepEqual(weekCost(service, 'p1', new Date(at(16))), { off: 'cost' });
  service.saveSetting('p1', 'index', 'off');
  assert.deepEqual(weekCost(service, 'p1', new Date(at(16))), { off: 'index' });
});

test('the summary has the last 8 weeks, also those with no costs, the titles of now, and the reviews', async () => {
  const { service } = app({ progress: { done: 40, total: 120 }, meta: { c1: 'New title' } });
  fill(service.store);
  service.store.addReview({ id: 'r1', projectId: 'p1', sessionId: 'rv', at: at(16), scope: { sessionIds: ['c1', 'c2'], until: at(16) } });
  const found = plain(await summary(service, 'p1', new Date(at(16, 12))));
  assert.deepEqual(found.progress, { done: 40, total: 120 });
  assert.deepEqual(
    found.costs.weeks.map(({ week }) => week),
    ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'],
  );
  assert.deepEqual(
    found.costs.weeks.map(({ costs }) => costs.map(({ cli }) => cli)),
    [[], [], [], [], [], [], ['claude'], ['claude', 'codex']],
  );
  assert.deepEqual(
    found.costs.sessions.map(({ sessionId, title }) => [sessionId, title]),
    [
      ['c1', 'New title'],
      ['x1', 'Codex'],
      ['c2', 'Unpriced'],
    ],
  );
  assert.equal(found.costs.total, 3);
  assert.deepEqual(found.reviews, [{ id: 'r1', sessionId: 'rv', at: at(16), sessions: 2, todos: [{ id: 't1', text: 'Write a script', done: true }] }]);
  assert.deepEqual(found.signals, []);
});

test('the weeks of the summary are those of the calendar where the clocks change', async () => {
  process.env.TZ = 'America/Los_Angeles';
  const { service } = app();
  commit(service.store, { sessionId: 'c1', projectPath: APP }, [call('a', '2026-11-02T18:00:00.000Z', 'Bash', 'ls'), usage('2026-11-02T18:00:00.000Z', PRICED, MILLION), usage('2026-10-26T18:00:00.000Z', PRICED, MILLION)]);
  const { costs } = await summary(service, 'p1', new Date('2026-11-04T20:00:00Z'));
  assert.deepEqual(
    costs.weeks.slice(-3).map(({ week, costs: of }) => [week, of.length]),
    [
      ['2026-10-19', 0],
      ['2026-10-26', 1],
      ['2026-11-02', 1],
    ],
  );
});

test('what a project turned off is null, one without an index has no summary, and one without sessions asks nothing', async () => {
  const asked = [];
  const { service } = app({
    count: async (ask, database) => {
      asked.push(ask);
      return countActivity(database, ask);
    },
  });
  const empty = await summary(service, 'p1', new Date(at(16)));
  assert.deepEqual([asked.length, empty.totals, empty.costs.total], [0, NOTHING_COUNTED.totals, 0]);
  fill(service.store);
  service.saveSetting('p1', 'cost', 'off');
  service.saveSetting('p1', 'review', 'off');
  const some = await summary(service, 'p1', new Date(at(16)));
  assert.deepEqual([some.costs, some.signals, some.reviews, some.totals.sessions], [null, null, null, 4]);
  assert.equal(asked.length, 1);
  assert.deepEqual([asked[0].cost, asked[0].review, asked[0].output, asked[0].since, asked[0].firstWeek], [false, false, true, at(16 - 30), '2026-10-26T00:00:00.000Z']);
  service.saveSetting('p1', 'index', 'off');
  assert.equal(await summary(service, 'p1', new Date(at(16))), null);
});

test('the project of a session with something, null outside every project, and undefined for one with nothing', () => {
  const { service } = app();
  fill(service.store);
  commit(service.store, { sessionId: 'away', projectPath: '/Users/demo/other' }, [call('z', at(1), 'Bash', 'ls')]);
  assert.deepEqual([service.projectOf('c1'), service.projectOf('away'), service.projectOf('nobody')], ['p1', null, undefined]);
  assert.deepEqual([service.isKept('fresh'), service.isKept('nobody'), service.isReadingPast()], [true, false, false]);
});

test('the indexing worker counts on the real database, between its other jobs, as it is counted here', async () =>
  assert.doesNotReject(
    underElectron(`
  const { at, call, commit, usage } = require(${file('testing/activity-rig')});
  const { ActivityStore } = require(${file('src/main/activity/store')});
  const { countActivity } = require(${file('src/main/activity/counts')});
  const { SessionIndexer } = require(${file('session-indexer')});
  const store = new ActivityStore(database);
  commit(store, { sessionId: 'c1', title: 'One' }, [call('a', at(8), 'Bash', 'npm test'), call('b', at(8, 11), 'Bash', 'npm test'), usage(at(8), 'claude-opus-4-5', { input: 1_000_000 })]);
  commit(store, { sessionId: 'x1', title: 'Two', cli: 'codex' }, [call('c', at(9), 'Bash', 'ls'), usage(at(9), 'nobody-knows', { input: 10 })]);
  const ask = { sessionIds: ['c1', 'x1'], since: at(1), firstWeek: at(1), cost: true, review: true, output: true };
  const errors = [];
  const indexer = new SessionIndexer({ projectsDir: path.join(process.env.AXIBOARD_DATA_DIR, 'projects'), onError: err => errors.push(err), onActivity: () => {} });
  const { counted } = await indexer.maintain({ kind: 'count-activity', ...ask });
  assert.deepEqual(counted, countActivity(database, ask));
  assert.deepEqual(counted.totals, { sessions: 2, actions: 3, errors: 0, agents: 0 });
  assert.deepEqual(counted.weeks, [{ week: '2026-12-07', cli: 'claude', usd: 5, unpriced: [] }, { week: '2026-12-07', cli: 'codex', usd: 0, unpriced: ['nobody-knows'] }]);
  const failed = await indexer.maintain({ kind: 'count-activity', ...ask, since: {} });
  assert.equal(typeof failed.error, 'string', 'a count that fails is an answer');
  assert.deepEqual(errors, []);
  await indexer.close();
`),
  ));
