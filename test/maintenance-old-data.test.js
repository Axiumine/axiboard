// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Deleting the past of a project (src/main/maintenance/old-data.ts, old-plan.ts,
// src/main/activity/forget.ts), on the app's own database and with the real
// indexing worker, asked as a page does (src/main/maintenance/ipc.ts).
const { test } = require('node:test');
const { file, underElectron: run } = require('../testing/electron-db');

/** The project p1 has something before and after 2026-09-21, midnight; p2 has old things of its own. */
const SETUP = `
  const { ActivityStore } = require(${file('src/main/activity/store')});
  const { ActivityQueries } = require(${file('src/main/activity/queries')});
  const { countActivity } = require(${file('src/main/activity/counts')});
  const { FactoryStore } = require(${file('src/main/factory/store')});
  const { createJobFiles } = require(${file('src/main/factory/job-files')});
  const { createMaintenance } = require(${file('src/main/app/maintenance-wiring')});
  const { SessionIndexer } = require(${file('session-indexer')});
  const RealDate = Date;
  const NOW = Date.UTC(2026, 11, 21, 12);
  globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [NOW])); } static now() { return NOW; } };
  const OLD = '2026-08-01T10:00:00.000Z';
  const EDGE = '2026-09-21T00:00:00.000Z';
  const NEW = '2026-12-01T10:00:00.000Z';
  const store = new ActivityStore(database);
  const factory = new FactoryStore(database);
  const files = createJobFiles(path.join(db.DATA_DIR, 'factory', 'jobs'));
  const rows = (sql, ...args) => database.prepare(sql).all(...args).map(row => ({ ...row }));
  const transcripts = path.join(path.dirname(db.DATA_DIR), 'transcripts');
  fs.mkdirSync(transcripts);
  const did = (sessionId, projectPath, times, { isThere = true, name = path.join(transcripts, sessionId + '.jsonl') } = {}) => {
    if (isThere) fs.writeFileSync(name, 'x');
    const cursor = store.open(name, { sessionId, agent: null, head: 'h', size: 10 });
    store.commit({ ...cursor, offset: 1, stamp: 's' }, { sessionId, cli: 'claude', projectPath, title: sessionId }, times.flatMap((at, i) => [
      { kind: 'call', id: 'c' + i, at, tool: 'Bash', targets: ['ls'], agent: null },
      { kind: 'usage', at, model: 'm', responses: 1, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 } },
    ]));
  };
  const job = (projectId, seq, stage, updatedAt, more = {}) => {
    const id = seq + '-job';
    factory.saveJob({ projectId, id, seq, stage, item: { key: 'todo:' + seq, title: 'Job ' + seq }, updatedAt, ...more });
    factory.addEvent(projectId, id, 'k', {});
    files.write(projectId, id, 'spec.md', 'x');
  };
  const entry = (id, kind, fields = {}) => db.insertPlanEntry({
    id, projectId: 'p1', kind, phaseId: null, position: 0, text: 'Text of ' + id, done: 1, createdAt: OLD, createdBy: null, updatedAt: OLD, updatedBy: null, deletedAt: null, archivedAt: null, ...fields,
  });
  for (const id of ['p1', 'p2']) db.insertProject({ id, name: id, slug: id, root: '/work/' + id, created: 'c', modified: 'c' });
  const indexer = new SessionIndexer({ projectsDir: path.join(process.env.AXIBOARD_DATA_DIR, 'projects') });
  const handlers = new Map();
  const emitted = [];
  createMaintenance({ handle: (channel, fn) => handlers.set(channel, fn), on() {} }, {
    powerMonitor: { on() {} }, db, projects: { onProjectDeleted() {} }, activity: { queries: new ActivityQueries(database) },
    wrappers: { guarded: fn => fn }, emit: (...args) => emitted.push(args.join(' ')), isUpdating: () => false, indexer, log: console,
  });
  const state = (...args) => handlers.get('get-project-data')(...args);
  const remove = (...args) => handlers.get('delete-old-project-data')(...args);
  const DAY = '2026-09-21';
  const ALL = ['activity', 'factory', 'plan'];
`;
const underElectron = (script) => run(`${SETUP}\n${script}`);

test('the past of a project', { concurrency: 4 }, async (t) => {
  await Promise.all([
    t.test('the activity goes up to the first moment of the day; what came after stays, in the same session too', () =>
      underElectron(`
      did('before', '/work/p1', [OLD, OLD]);
      did('before-gone', '/work/p1', [OLD], { isThere: false });
      did('across', '/work/p1', [OLD, EDGE, NEW]);
      did('after', '/work/p1', [NEW]);
      did('other', '/work/p2', [OLD]);
      store.open('opencode:oc', { sessionId: 'oc', agent: null, head: 'h', size: 10 });
      store.commit({ ...store.open('opencode:oc', { sessionId: 'oc', agent: null, head: 'h', size: 10 }), stamp: 's' }, { sessionId: 'oc', cli: 'opencode', projectPath: '/work/p1', title: null }, [{ kind: 'call', id: 'o', at: OLD, tool: 'bash', targets: ['ls'], agent: null }]);
      for (const [id, projectId, at] of [['r1', 'p1', OLD], ['r2', 'p1', NEW], ['r3', 'p2', OLD]]) store.addReview({ id, projectId, sessionId: id, at, scope: { sessionIds: [], until: at } });
      const old = { actions: 5, sessions: 4, reviews: 1, jobs: 0, phases: 0, todos: 0 };
      assert.deepEqual(state('p1', DAY).old, old);
      assert.deepEqual(await remove('p1', DAY, ['activity']), { deleted: old, canCompact: false });
      assert.deepEqual(emitted, ['activity-changed p1', 'database-changed']);
      assert.deepEqual(rows('SELECT sessionId, at FROM activity_actions ORDER BY sessionId, at'), [
        { sessionId: 'across', at: EDGE }, { sessionId: 'across', at: NEW }, { sessionId: 'after', at: NEW }, { sessionId: 'other', at: OLD },
      ]);
      assert.deepEqual(rows('SELECT sessionId, day FROM activity_usage ORDER BY sessionId, day').map(row => row.sessionId + ' ' + row.day), ['across 2026-09-21', 'across 2026-12-01', 'after 2026-12-01', 'other 2026-08-01']);
      assert.deepEqual(rows('SELECT sessionId, startedAt FROM activity_sessions ORDER BY sessionId'), [{ sessionId: 'across', startedAt: EDGE }, { sessionId: 'after', startedAt: NEW }, { sessionId: 'other', startedAt: OLD }]);
      assert.deepEqual(rows('SELECT id FROM activity_reviews ORDER BY id').map(row => row.id), ['r2', 'r3']);
      assert.deepEqual(rows('SELECT DISTINCT sessionId FROM activity_files ORDER BY 1').map(row => row.sessionId), ['across', 'after', 'before', 'oc', 'other'], 'only a transcript that is gone is forgotten');
      assert.equal(store.keptSince('p1'), EDGE);
      assert.equal(store.keptSince('p2'), '');
      // An older day later takes nothing back.
      await remove('p1', '2026-01-01', ['activity']);
      assert.equal(store.keptSince('p1'), EDGE);
      await indexer.close();
    `),
    ),
    t.test('the jobs that were over go, but those an open job builds on; the open and the stopped ones stay', () =>
      underElectron(`
      job('p1', 1, 'merged', OLD);
      job('p1', 2, 'rejected', OLD);
      job('p1', 3, 'merged', OLD);
      job('p1', 4, 'pr-ready', OLD, { parentJobId: '3-job' });
      job('p1', 5, 'stopped', OLD);
      job('p1', 6, 'merged', EDGE);
      job('p1', 7, 'merged', OLD, { parentJobId: '1-job' });
      job('p2', 1, 'merged', OLD);
      assert.equal(state('p1', DAY).old.jobs, 3);
      assert.deepEqual((await remove('p1', DAY, ['factory'])).deleted, { actions: 0, sessions: 0, reviews: 0, jobs: 3, phases: 0, todos: 0 });
      assert.deepEqual(emitted, ['factory-changed p1', 'database-changed']);
      assert.deepEqual(factory.listJobs('p1').map(({ id }) => id), ['3-job', '4-job', '5-job', '6-job']);
      assert.deepEqual(fs.readdirSync(path.join(db.DATA_DIR, 'factory', 'jobs', 'p1')).sort(), ['3-job', '4-job', '5-job', '6-job']);
      assert.equal(factory.events('p1', '1-job').length, 0);
      assert.deepEqual(factory.knownItems('p1'), ['todo:1', 'todo:2', 'todo:7']);
      assert.equal(factory.nextSeq('p1'), 8);
      assert.equal(factory.listJobs('p2').length, 1);
    `),
    ),
    t.test('the plan loses its old archive and what was deleted long ago; what is active keeps its links', () =>
      underElectron(`
      entry('phase-old', 'phase', { archivedAt: OLD });
      entry('item-of-old', 'item', { phaseId: 'phase-old' });
      entry('phase-new', 'phase', { archivedAt: NEW });
      entry('item-of-new', 'item', { phaseId: 'phase-new' });
      entry('phase-active', 'phase', { done: null });
      entry('item-active', 'item', { phaseId: 'phase-active' });
      entry('item-deleted', 'item', { phaseId: 'phase-active', deletedAt: OLD });
      entry('item-deleted-now', 'item', { phaseId: 'phase-active', deletedAt: NEW });
      entry('todo-old', 'todo', { archivedAt: OLD });
      entry('todo-edge', 'todo', { archivedAt: EDGE });
      entry('todo-open', 'todo', { done: 0 });
      entry('todo-other', 'todo', { projectId: 'p2', archivedAt: OLD });
      const link = (name, entryId, at, projectId = 'p1') => db.insertPlanLink({ projectId, file: 'f', itemText: name, sessionId: name, kind: 'done', at, entryId });
      link('of an old item', 'item-of-old', NEW);
      link('of an active item', 'item-active', OLD);
      link('of nothing any more', 'not-there', OLD);
      link('Text of item-active', null, OLD);
      link('a text that is gone', null, OLD);
      link('a new one of nothing', null, NEW);
      link('of another project', null, OLD, 'p2');
      for (const [n, kind, importedAt] of [[1, 'migration', OLD], [2, 'pending', OLD], [3, 'migration', NEW]]) db.insertPlanImport({ projectId: 'p1', file: 'plan.md', kind, importedAt, sha256: String(n), content: 'x', backupPath: null, revision: null });
      for (const [revision, updatedAt] of [[1, OLD], [2, OLD]]) db.savePlanDoc({ projectId: 'p1', body: 'v' + revision, revision, updatedAt, updatedBy: null });
      assert.deepEqual(state('p1', DAY).old, { actions: 0, sessions: 0, reviews: 0, jobs: 0, phases: 1, todos: 1 });
      assert.deepEqual((await remove('p1', DAY, ['plan'])).deleted, { actions: 0, sessions: 0, reviews: 0, jobs: 0, phases: 1, todos: 1 });
      assert.deepEqual(emitted, ['project-plan-changed p1', 'database-changed']);
      assert.deepEqual(rows("SELECT id FROM plan_entries WHERE projectId = 'p1' ORDER BY id").map(row => row.id), ['item-active', 'item-deleted-now', 'item-of-new', 'phase-active', 'phase-new', 'todo-edge', 'todo-open']);
      assert.deepEqual(rows('SELECT sessionId FROM plan_links ORDER BY sessionId').map(row => row.sessionId), ['Text of item-active', 'a new one of nothing', 'of an active item', 'of another project']);
      assert.deepEqual(rows('SELECT sha256 FROM plan_imports ORDER BY sha256').map(row => row.sha256), ['2', '3']);
      assert.deepEqual(rows('SELECT revision FROM plan_doc_revisions').map(row => row.revision), [2], 'the text it has now');
      assert.equal(db.listPlanEntries('p2').length, 1);
    `),
    ),
    t.test('the room of a project and what its sessions did are measured by the worker, up to a moment', () =>
      underElectron(`
      did('mine', '/work/p1', [OLD, OLD, EDGE, NEW]);
      did('later', '/work/p1', [NEW]);
      did('other', '/work/p2', [OLD]);
      const measure = (...args) => handlers.get('measure-project-data')(...args);
      const { bytes, actions, sessions } = await measure('p1', EDGE);
      assert.deepEqual([bytes, actions, sessions], [state('p1').bytes, 2, 1]);
      assert.ok(bytes > 0);
      assert.deepEqual([await measure('nope', EDGE), await measure(5, EDGE)], [{ error: 'There is no such project.' }, { error: 'There is no such project.' }]);
      const ask = { sessionIds: ['mine', 'later'], since: EDGE, firstWeek: OLD, cost: true, review: true, output: true };
      const { counted } = await indexer.maintain({ kind: 'count-activity', ...ask });
      assert.deepEqual(counted, countActivity(database, ask), 'and so is what its Overview counts');
      assert.equal(counted.totals.actions, 3);
      for (const [answer, error] of [[{ error: 'database is locked' }, 'database is locked'], [{ done: true }, 'The database was not measured.']]) {
        indexer.maintain = async () => answer;
        assert.deepEqual(await measure('p1', EDGE), { error });
      }
    `),
    ),
    t.test('what a page asks is checked, the room is what the project has a share of, and a day is that of the user', () =>
      underElectron(`
      did('mine', '/work/p1', [OLD, OLD, OLD]);
      did('other', '/work/p2', [OLD]);
      job('p1', 1, 'merged', OLD);
      const { bytes, old } = state('p1');
      assert.equal(old, null);
      assert.ok(bytes > state('p2').bytes && bytes < compactable(), String(bytes));
      function compactable() { return database.prepare('SELECT page_count * page_size AS n FROM pragma_page_count, pragma_page_size').get().n; }
      db.insertProject({ id: 'p3', name: 'p3', slug: 'p3', root: '/work/p3', created: 'c', modified: 'c' });
      assert.equal(state('p3', null).bytes, 0);
      const NO_PROJECT = { error: 'There is no such project.' };
      const NOT_A_DAY = { error: 'Choose a day, such as 2026-01-31.' };
      const TOO_NEW = { error: 'Choose a day at least a week ago: what is newer is not deleted.' };
      assert.deepEqual([state('nope', DAY), state(5), await remove('nope', DAY, ALL)], [NO_PROJECT, NO_PROJECT, NO_PROJECT]);
      for (const day of ['', 'yesterday', '2026-13-45', '2026-9-1', 5]) assert.deepEqual([state('p1', day), await remove('p1', day, ALL)], [NOT_A_DAY, NOT_A_DAY], String(day));
      assert.deepEqual(await remove('p1', undefined, ALL), NOT_A_DAY);
      assert.deepEqual([state('p1', '2026-12-15'), await remove('p1', '2027-01-01', ALL)], [TOO_NEW, TOO_NEW]);
      assert.equal(state('p1', '2026-12-14').old.actions, 3);
      const NO_PARTS = { error: 'Choose at least one thing to delete.' };
      assert.deepEqual([await remove('p1', DAY, []), await remove('p1', DAY, ['sessions']), await remove('p1', DAY, 'activity')], [NO_PARTS, NO_PARTS, NO_PARTS]);
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM activity_actions').get().n, 4, 'nothing was deleted');
      // In Rome that day starts two hours before midnight in London.
      process.env.TZ = 'Europe/Rome';
      did('late', '/work/p2', ['2026-09-20T21:59:59.999Z', '2026-09-20T22:00:00.000Z']);
      assert.equal(state('p2', DAY).old.actions, 2);
      assert.equal((await remove('p2', DAY, ALL)).deleted.actions, 2);
      assert.deepEqual(rows("SELECT at FROM activity_actions WHERE sessionId = 'late'"), [{ at: '2026-09-20T22:00:00.000Z' }]);
      // The worker cannot do it: the page hears why.
      indexer.maintain = async () => ({ error: 'database is locked' });
      assert.deepEqual(await remove('p1', DAY, ALL), { error: 'database is locked' });
    `),
    ),
  ]);
});
