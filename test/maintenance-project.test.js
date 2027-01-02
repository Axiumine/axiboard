// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes with a project that is deleted (src/main/maintenance/project-data.ts,
// src/main/activity/forget.ts), on the app's own database, as main.ts puts it
// together (src/main/app/maintenance-wiring.ts).
const { test } = require('node:test');
const { file, underElectron: run } = require('../testing/electron-db');

const SETUP = `
  const { ActivityStore } = require(${file('src/main/activity/store')});
  const { ActivityQueries } = require(${file('src/main/activity/queries')});
  const { hasGone } = require(${file('src/main/activity/forget')});
  const { FactoryStore } = require(${file('src/main/factory/store')});
  const { createJobFiles } = require(${file('src/main/factory/job-files')});
  const { createHandoffFiles } = require(${file('src/main/handoff/files')});
  const { askBeforeDelete } = require(${file('src/main/project-hooks')});
  const { createMaintenance } = require(${file('src/main/app/maintenance-wiring')});
  const { SessionIndexer } = require(${file('session-indexer')});
  const { createSetupStore } = require(${file('src/main/agent-setup/store')});
  const { SessionPullRequests } = require(${file('src/main/session-pull-requests')});
  const { SessionLater } = require(${file('src/main/session-later')});
  const { AgentStore } = require(${file('src/main/agents/store')});
  const agents = new AgentStore(database);
  const remember = database.prepare('INSERT INTO agent_profile_memory (id, profileId, projectId, kind, text, state, "by", createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  remember.run('everywhere', 'a', null, 'fact', 'Everywhere.', 'active', 'user', 'c', 'c');
  const setups = createSetupStore(database);
  const { DEFAULT_LAYOUT } = require(${file('shared/src/overview/catalog')});
  const { OverviewLayouts } = require(${file('src/main/overview/layouts')});
  const { ChosenRemotes } = require(${file('src/main/overview/remotes')});
  const { SessionMarks, Visits } = require(${file('src/main/overview/visits')});
  const [layouts, remotes, marks, visits] = [OverviewLayouts, ChosenRemotes, SessionMarks, Visits].map(One => new One(database));
  layouts.save(null, DEFAULT_LAYOUT, 0);
  const { ChangeLog } = require(${file('src/main/manage/change-log')});
  const { ExternalClients } = require(${file('src/main/external/client-store')});
  const apps = new ExternalClients(database);
  apps.add({ name: 'Claude web', level: 'read', readsContent: false, everyProject: false, projectIds: ['p1', 'p2'] });
  const changes = new ChangeLog(database);
  const store = new ActivityStore(database);
  const factory = new FactoryStore(database);
  const files = createJobFiles(path.join(db.DATA_DIR, 'factory', 'jobs'));
  const at = n => new Date(Date.UTC(2026, 11, 1, 10, 0, n)).toISOString();
  const count = (table, where = '1') => database.prepare('SELECT COUNT(*) AS n FROM ' + table + ' WHERE ' + where).get().n;
  /** A session that did some things. */
  const did = (sessionId, projectPath, actions) => {
    const cursor = store.open('/t/' + sessionId + '.jsonl', { sessionId, agent: null, head: 'h', size: 10 });
    store.commit({ ...cursor, offset: 10, stamp: 's' }, { sessionId, cli: 'claude', projectPath, title: sessionId }, [
      ...Array.from({ length: actions }, (_, i) => ({ kind: 'call', id: 'c' + i, at: at(i % 60), tool: 'Bash', targets: ['ls'], agent: null })),
      { kind: 'usage', at: at(1), model: 'm', responses: 1, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 } },
    ]);
    const sub = store.open('/t/' + sessionId + '-sub.jsonl', { sessionId, agent: 'ag', head: 'h', size: 10 });
    store.commit({ ...sub, offset: 10, stamp: 's' }, { sessionId, cli: 'claude', projectPath, title: sessionId },
      [{ kind: 'call', id: 'sub', at: at(1), tool: 'Bash', targets: ['ls'], agent: 'ag' }], { type: 'Explore', task: 'Look', model: 'm' });
  };
  const job = (projectId, seq, stage) => {
    const id = seq + '-job';
    factory.saveJob({ projectId, id, seq, stage, item: { title: 'Job ' + seq }, updatedAt: at(0) });
    factory.addEvent(projectId, id, 'k', {});
    files.write(projectId, id, 'spec.md', 'x');
  };
  for (const id of ['p1', 'p2']) {
    db.insertProject({ id, name: id.toUpperCase(), slug: id, root: '/work/' + id, created: 'c', modified: 'c' });
    db.insertTrack({ id: 't-' + id, projectId: id, name: 'T', created: 'c' });
    store.saveSetting(id, 'cost', 'off');
    store.addReview({ id: 'r-' + id, projectId: id, sessionId: 'x', at: at(0), scope: { sessionIds: [], until: at(0) } });
    factory.saveSettings(id, factory.settings(id));
    factory.setMark(id, 'todo:1', true);
    job(id, 1, 'merged');
    setups.save(id, '/work/' + id, new Map());
    layouts.save(id, DEFAULT_LAYOUT, 0);
    remotes.choose({ projectId: id, service: 'github', path: '/work/' + id, remote: 'upstream' });
    visits.see(id, true);
    remember.run('m-' + id, 'a', id, 'fact', 'Of a project.', 'active', 'user', 'c', 'c');
    agents.links.linkSession({ sessionId: 'agent-' + id, profileId: 'a', profileName: 'Reviewer', revision: 1, how: 'started', fromSessionId: null, projectId: id, choices: null, toolLimit: null, startedAt: at(0) });
    agents.defaults.set({ scope: 'project', scopeId: id, projectId: id }, 'a');
    agents.asks.add({ profile: { id: 'a', name: 'Reviewer', cli: 'claude' }, callerId: 'agent-' + id, projectId: id, question: 'q' });
    changes.record({ sessionId: 'x', projectId: id, tool: 't', op: 'o', targetType: 'project', targetId: id, targetProjectId: id, before: {}, after: {} });
  }
  did('in-folder', '/work/p1/api', 12001);
  did('filed', '/elsewhere', 3);
  did('other', '/work/p2', 4);
  db.setSessionAssignment('filed', 'p1', null);
  db.upsertCachedSessions([{ sessionId: 'quiet', folder: 'f', projectPath: '/work/p1' }]);
  store.open('/t/quiet.jsonl', { sessionId: 'quiet', agent: null, head: 'h', size: 10 });
  const indexer = new SessionIndexer({ projectsDir: path.join(process.env.AXIBOARD_DATA_DIR, 'projects') });
  const listeners = [];
  const wire = () => createMaintenance({ handle() {}, on() {} }, {
    powerMonitor: { on() {} }, db, projects: { onProjectDeleted: hear => listeners.push(hear) },
    activity: { queries: new ActivityQueries(database) }, wrappers: { guarded: fn => fn }, emit() {}, isUpdating: () => false, indexer, log: console,
  });
  /** The part of projects.ts that deletes: the question, the rows, and the news. */
  const remove = (id) => {
    const before = askBeforeDelete(db.getProject(id));
    if (before.error) return before.error;
    db.deleteProject(id, before.clean);
    return null;
  };
  // A session of each project continues another; one of p1's is linked from outside any project.
  for (const [sessionId, fromSessionId, projectId] of [['next', 'filed', 'p1'], ['next-2', 'other', 'p2'], ['quiet', 'loose', null]]) {
    store.addHandoff({ sessionId, fromSessionId, projectId, title: 't', at: at(0) });
  }
  // Both projects worked on the same pull request, and p1 on one of its own.
  const pullRequests = new SessionPullRequests(database);
  const address = number => 'https://github.com/o/shop/pull/' + number;
  for (const [sessionId, number] of [['filed', 1], ['filed', 2], ['other', 1]]) pullRequests.link(sessionId, address(number));
  for (const number of [1, 2]) pullRequests.save(address(number), { state: 'OPEN', title: 'T', isDraft: false, review: null, checks: null }, 1);
  const later = new SessionLater(database);
  for (const id of ['filed', 'other']) later.put(id, { until: at(9), note: '' }, false);
  for (const id of ['in-folder', 'filed', 'quiet', 'other', 'loose']) marks.finished(id);
  const copies = createHandoffFiles(db.DATA_DIR);
  for (const id of ['filed', 'other', 'loose']) copies.write(id, id);
  const copied = () => fs.readdirSync(path.join(db.DATA_DIR, 'handoffs')).sort();
  const tables = database.prepare("SELECT m.name FROM sqlite_schema m JOIN pragma_table_info(m.name) c ON c.name = 'projectId' WHERE m.type = 'table'").all().map(row => row.name);
`;
const underElectron = (script) => run(`${SETUP}\n${script}`);

test('a project that is deleted', { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test('nothing of it is left, and the others keep all they have', () =>
      underElectron(`
      wire();
      assert.ok(['factory_jobs', 'activity_reviews', 'plan_entries', 'session_handoffs', 'agent_setup', 'session_changes', 'external_client_projects', 'overview_layouts', 'project_visits', 'chosen_remotes', 'agent_profile_memory', 'agent_profile_sessions', 'agent_profile_defaults'].every(name => tables.includes(name)), tables.join());
      assert.equal(remove('p1'), null);
      for (const table of tables) assert.equal(count(table, "projectId = 'p1'"), 0, table);
      assert.deepEqual(database.prepare('SELECT sessionId FROM activity_gone ORDER BY 1').all().map(row => row.sessionId), ['filed', 'in-folder', 'quiet']);
      listeners[0]({ projectId: 'p1' });
      listeners[0]({ projectId: 'never-asked-about' }); // nothing to remove
      assert.deepEqual(fs.readdirSync(path.join(db.DATA_DIR, 'factory', 'jobs')), ['p2']);
      assert.deepEqual(copied(), ['loose.md', 'other.md']);
      await indexer.maintain({ kind: 'forget-gone' });
      for (const table of ['activity_agents', 'activity_actions', 'activity_usage', 'activity_files', 'activity_sessions']) {
        assert.deepEqual(database.prepare('SELECT DISTINCT sessionId FROM ' + table).all().map(row => row.sessionId), ['other'], table);
      }
      assert.equal(count('activity_actions'), 5);
      assert.equal(hasGone(database), false);
      for (const table of ['activity_off', 'activity_reviews', 'factory_jobs', 'factory_events', 'factory_settings', 'factory_marks', 'tracks', 'session_changes', 'overview_layouts', 'project_visits', 'chosen_remotes', 'agent_profile_memory', 'agent_profile_sessions', 'agent_profile_defaults']) assert.equal(count(table, "projectId = 'p2'"), 1, table);
      assert.equal(count('agent_profile_memory', 'projectId IS NULL'), 1, 'what an agent knows everywhere stays');
      assert.equal(count('overview_layouts', "projectId = ''"), 1, 'the common layout is of every project');
      assert.deepEqual([...marks.of(new Set(['in-folder', 'filed', 'quiet', 'other', 'loose'])).keys()].sort(), ['loose', 'other']);
      assert.equal(count('session_cache'), 1, 'its sessions stay in the lists');
      assert.deepEqual(apps.list().map(app => app.projectIds), [['p2']]);
      assert.deepEqual(store.handoffs().map(link => link.sessionId), ['next-2']);
      assert.deepEqual(Object.keys(pullRequests.all()), ['other']);
      assert.deepEqual(Object.keys(later.all(at(0))), ['other']);
      assert.deepEqual(database.prepare('SELECT url FROM session_pull_request_states').all().map(row => row.url), [address(1)]);
      await indexer.close();
    `),
    ),
    t.test('it is kept while its factory has work that is not over', () =>
      underElectron(`
      wire();
      for (const [seq, stage] of [[2, 'stopped'], [3, 'queued']]) job('p1', seq, stage);
      assert.equal(remove('p1'), 'P1 was not removed: its software factory has jobs that are not over (2-job, 3-job). Let them finish, or reject them, then remove the project.');
      for (const [seq, stage] of [[4, 'build'], [5, 'pr-ready'], [6, 'rejected']]) job('p1', seq, stage);
      assert.match(remove('p1'), /\\(2-job, 3-job, 4-job and 1 more\\)/);
      assert.equal(db.getProject('p1').name, 'P1');
      assert.equal(count('activity_gone'), 0);
      for (const seq of [2, 3, 4, 5]) job('p1', seq, 'rejected');
      assert.equal(remove('p1'), null);
    `),
    ),
    t.test('what an app that quit did not delete is deleted at the next start; a deletion that fails changes nothing', () =>
      underElectron(`
      wire();
      const before = askBeforeDelete(db.getProject('p1'));
      assert.throws(() => db.deleteProject('p1', () => { before.clean(); throw new Error('no'); }), /no/);
      assert.deepEqual([store.handoffs().length, copied().length], [3, 3]);
      assert.deepEqual([db.getProject('p1').name, count('activity_gone'), count('factory_jobs')], ['P1', 0, 2]);
      assert.equal(remove('p1'), null);
      assert.equal(count('activity_actions', "sessionId = 'in-folder'"), 12002);
      wire().start(); // the next start
      for (let waited = 0; hasGone(database); waited += 20) {
        assert.ok(waited < 20000, 'not in time');
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.equal(count('activity_actions'), 5);
      await indexer.close();
    `),
    ),
  ]);
});
