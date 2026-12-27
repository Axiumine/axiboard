// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview as main.ts puts it together (src/main/app/overview-*wiring.ts), on the app's own database: its sources read
// through the app's own handlers, the marks and the visits that follow the app's events, and what goes with a project.
const { test } = require('node:test');
const { file, underElectron: run } = require('../testing/electron-db');

const SETUP = `
  const { mock } = require('node:test');
  const { execFileSync } = require('node:child_process');
  const { createOverview } = require(${file('src/main/app/overview-wiring')});
  const { ActivityStore } = require(${file('src/main/activity/store')});
  const { ChangeLog } = require(${file('src/main/manage/change-log')});
  const { createClaudeAccounts } = require(${file('src/main/claude-accounts')});
  const { forgeIpc } = require(${file('src/main/forge-answers')});
  const { install } = require(${file('ipc-registry')});
  const { startHolding, takeHeld } = require(${file('src/main/maintenance/held-writes')});
  const { askBeforeDelete } = require(${file('src/main/project-hooks')});
  const { SOURCE_KINDS } = require(${file('shared/src/overview/sources')});
  const projects = require(${file('src/main/projects')});
  // The programs of this computer are not asked: they would answer of its user.
  const { existsSync } = fs;
  fs.existsSync = name => !/[\\\\/](gh|glab|hg|claude|codex)(\\.exe)?$/.test(String(name)) && existsSync(name);
  const START = Date.UTC(2026, 11, 24, 12);
  mock.timers.enable({ apis: ['Date'], now: START });
  const home = fs.realpathSync(process.env.HOME);
  const root = path.join(home, 'shop');
  const docs = path.join(home, 'docs');
  for (const folder of [root, docs, path.join(docs, '.hg')]) fs.mkdirSync(folder, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '--quiet');
  for (const [name, slug] of [['origin', 'someone/shop'], ['upstream', 'acme/shop']]) git('remote', 'add', name, 'https://github.com/' + slug + '.git');
  for (const [id, folder] of [['p1', root], ['p2', path.join(home, 'other')]]) db.insertProject({ id, name: id.toUpperCase(), slug: id, root: folder, created: 'c', modified: 'c' });
  db.upsertProjectFolder({ projectId: 'p1', path: docs, mode: 'in-place' });
  db.insertTrack({ id: 'track', projectId: 'p1', name: 'Checkout', created: 'c' });
  db.upsertCachedSessions(['one', 'two', 'aside'].map(sessionId => ({ sessionId, folder: 'f', projectPath: root, summary: 'Do ' + sessionId, modified: new Date(START).toISOString() })));
  db.setArchived('aside', true);
  projects.init({ db, log: console });
  new ActivityStore(database);
  const changes = new ChangeLog(database);

  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => { handlers.set(channel, fn); }, on() {} };
  install(ipcMain);
  const asked = [];
  const answers = {
    'get-confirmations': [], 'get-open-questions': [], 'get-session-states': [{ sessionId: 'one', busy: true, attention: false, exited: false }], 'get-project-plan': { plan: { phases: [] }, todos: [] },
    'list-tasks-for-projects': {}, 'list-schedules': [], 'get-process-usage': { owners: [{ kind: 'session', id: 'one', type: 'cli', rssBytes: 5, cpu: 1 }] },
    'get-session-pull-requests': { bySession: { one: [], aside: [] } }, 'get-sessions-later': { isOn: true, bySession: {} }, 'get-session-last-message': { text: 'All **done**' }, 'get-activity-settings': { index: true },
    'get-merge-queue': { unsupported: null, enabled: false }, 'measure-project-data': { bytes: 1, actions: 2, sessions: 3 }, 'get-language-servers': true, 'lsp-project-servers': [], 'count-agent-setup-changes': [],
  };
  for (const [channel, answer] of Object.entries(answers)) ipcMain.handle(channel, async () => answer);
  const forge = forgeIpc(ipcMain);
  forge.handle('get-pull-requests', async (...args) => { asked.push(args.slice(1)); return { ok: true, items: [], totalCount: 0 }; });
  forge.handle('edit-pull-request', async () => ({ ok: true }));

  const activeSessions = new Map([['one', { projectPath: root, _cliBusy: true, _openedAt: START - 5000 }]]);
  const [sinks, emitted, warned] = [[], [], []];
  const emit = (channel, ...args) => {
    emitted.push([channel, ...args]);
    for (const sink of sinks) sink(channel, args);
  };
  const off = { index: false, cost: false, review: false };
  const activity = { settings: () => off, sessionsOf: () => [], titleOf: () => '', reviews: () => [], progress: () => null, count: async () => null, queries: {}, isReadingPast: () => false };
  const overview = createOverview(ipcMain, {
    db, wrappers: { guarded: fn => (_event, ...args) => fn(...args), guardedEvent: fn => fn }, emit, addSink: sink => sinks.push(sink), activeSessions, log: { warn: (...args) => warned.push(args.join(' ')) },
    activity, claudeAccounts: createClaudeAccounts({ getSetting: db.getSetting, setSetting: db.setSetting, home, env: {} }), env: {}, harnessEnabled: () => false,
  });
  const WINDOW = {};
  const call = (channel, ...args) => handlers.get(channel)(WINDOW, ...args);
  const read = (source, projectId = 'p1') => call('read-overview-source', projectId, source, { force: true });
  const markOf = id => overview.marks.of(new Set([id])).get(id);
  const events = channel => emitted.filter(([name]) => name === channel).map(([, ...args]) => args);
`;
const underElectron = (script) => run(`${SETUP}\n${script}`);

test('the Overview in the app', { concurrency: 2 }, async (t) => {
  await Promise.all([
    t.test('every source of the computer answers, each through the handler of the app it asks', () =>
      underElectron(`
      const change = (sessionId, op, targetType, targetId, projectId = 'p1') => changes.record({ sessionId, projectId, tool: 't', op, targetType, targetId, targetProjectId: 'p1', before: {}, after: {} });
      change('one', 'move', 'session', 'two');
      change('one', 'star', 'session', 'without-a-title');
      change('one', 'set_track', 'track', 'track');
      change('of-another', 'set', 'project', 'p1', 'p2');
      const notHere = new Set(['graphs', 'architecture', 'pulls', 'mine', 'overlaps', 'issues', 'myIssues', 'runs', 'health', 'deployments', 'gitlab']);
      const found = {};
      for (const source of Object.keys(SOURCE_KINDS).filter(name => !notHere.has(name))) found[source] = await read(source);
      const states = state => Object.keys(found).filter(name => found[name].state === state).sort();
      assert.deepEqual(states('error').map(name => [name, found[name].message]), []);
      assert.deepEqual(states('off'), ['activity', 'cost', 'factory', 'queue']);
      assert.deepEqual(states('missing').filter(name => !['quota', 'hg', 'worktrees'].includes(name)), []);
      const { sessions, tree, processes, sessionPulls, changes: made, folders, signs, visits, days, git: state } = Object.fromEntries(Object.entries(found).map(([name, { value }]) => [name, value]));
      assert.deepEqual([sessions.sessions.map(({ session }) => session.sessionId), sessions.sessions[0].title], [['one'], 'Do one']);
      assert.equal(tree.archived, 1);
      assert.deepEqual(processes.sessions.map(({ session, bytes }) => [session, bytes]), [['Do one', 5]]);
      assert.deepEqual(Object.keys(sessionPulls.bySession), ['one'], 'and none of one that is archived');
      assert.deepEqual(made.changes.map(({ title, what }) => [title, what]), [['', 'Changed the project P1'], ['Do one', 'Changed the track “Checkout” of P1'], ['Do one', 'Pinned the session “New session”'], ['Do one', 'Moved the session “Do two”']]);
      assert.deepEqual(folders.folders.map(({ name }) => name), ['docs']);
      assert.deepEqual(signs.signs.map(({ sessionId, doing }) => [sessionId, doing]), [['one', null]]);
      assert.equal(visits.sinceAt, null);
      assert.equal(days.today, '2026-12-24');
      assert.equal(state.parts[0].name, 'shop');
      assert.equal(found.hg.text, 'Mercurial is not installed on this computer');
      assert.deepEqual(await read('plan', 'nope'), { state: 'error', message: 'There is no such project.' });
      db.setSetting('global', { sessionPullRequests: false, warnAgentSetup: false });
      assert.deepEqual([(await read('sessionPulls')).state, (await read('setup')).state], ['off', 'off']);
      assert.deepEqual(warned, []);
    `),
    ),
    t.test('the pull requests are asked of the remote the user chose, and again after a change made in the app', () =>
      underElectron(`
      const choice = { projectId: 'p1', service: 'github', path: root, remote: 'upstream' };
      const first = await read('pulls');
      assert.equal(first.state, 'ready', first.message);
      assert.equal(asked.at(-1)[2].remote, undefined);
      assert.deepEqual(await call('set-chosen-remote', { ...choice, path: docs + '/none' }), { error: 'Not a remote of a repository of the project.' });
      assert.deepEqual(await call('set-chosen-remote', choice), { ok: true });
      assert.deepEqual([events('chosen-remote-changed'), await call('get-chosen-remotes')], [[['p1', 'github', root, 'upstream']], [choice]]);
      const { value } = await read('pulls');
      assert.deepEqual([asked.at(-1)[2].remote, value.parts[0].remote], ['upstream', 'upstream']);
      const count = asked.length;
      const again = () => call('read-overview-source', 'p1', 'pulls');
      await again();
      assert.equal(asked.length, count, 'it is known');
      await call('edit-pull-request', 'p1', root, { kind: 'merge', number: 1 });
      await again();
      assert.equal(asked.length, count + 1);
    `),
    ),
    t.test('the sessions marked as unread come with the first words of their last message, unless the user keeps those words off', () =>
      underElectron(`
      const unread = async (event = WINDOW) => (await handlers.get('read-overview-source')(event, 'p1', 'marks')).value.unread.map(({ sessionId, said }) => [sessionId, said]);
      assert.deepEqual(await unread(), []);
      emit('session-notices-changed', { ready: ['one', 'two', 'aside', 5], attention: ['two'] });
      assert.deepEqual(await unread(), [['one', 'All done']]);
      db.setSetting('global', { agentTextComputer: false });
      assert.deepEqual([await unread(), await unread(null)], [[['one', null]], [['one', 'All done']]], 'a phone has a switch of its own');
      db.setSetting('global', { agentTextComputer: false, agentTextPhone: false });
      assert.deepEqual(await unread(null), [['one', null]]);
      emit('session-notices-changed', { ready: null });
      assert.deepEqual(await unread(), []);
      emit('session-notices-changed', { ready: ['two'] });
      assert.equal((await unread()).length, 1);
    `),
    ),
    t.test('the end of a turn is kept as the app hears of it, and nothing of a project that was deleted meanwhile', () =>
      underElectron(`
      mock.timers.reset();
      mock.timers.enable({ apis: ['Date', 'setTimeout'], now: START });
      activeSessions.set('two', { projectPath: root });
      emit('cli-busy-state', 'one', false);
      mock.timers.tick(1500);
      assert.equal(markOf('one').finishedAt, new Date(START).toISOString());
      emit('cli-busy-state', 'two', false);
      askBeforeDelete({ id: 'p2', name: 'P2' }).clean();
      askBeforeDelete({ id: 'p1', name: 'P1' }).clean();
      mock.timers.tick(1500);
      assert.equal(markOf('two'), undefined);
      // One that is in the lists stays there when it goes on under another id.
      activeSessions.set('new', { projectPath: root });
      emit('session-forked', 'one', 'new');
      assert.deepEqual([!!markOf('one'), !!markOf('new')], [true, false]);
    `),
    ),
    t.test('a look at a project while the database is compacted is answered at once and written after, with its time', () =>
      underElectron(`
      const see = (projectId = 'p1') => call('see-project', projectId, true);
      const minutes = count => mock.timers.setTime(Date.now() + count * 60_000);
      const lastSeen = () => Object.fromEntries(database.prepare('SELECT projectId, lastSeenAt FROM project_visits').all().map(({ projectId, lastSeenAt }) => [projectId, lastSeenAt]));
      assert.deepEqual(await see(), { sinceAt: null });
      startHolding();
      minutes(60);
      const at = new Date(Date.now()).toISOString();
      assert.deepEqual([await see(), await see('p2')], [{ sinceAt: null }, { sinceAt: null }]);
      assert.deepEqual(lastSeen(), { p1: new Date(START).toISOString() });
      db.deleteProject('p2', () => {});
      minutes(5);
      for (const write of takeHeld()) write();
      assert.deepEqual(lastSeen(), { p1: at });
      assert.deepEqual(await see(), { sinceAt: new Date(START).toISOString() });
      startHolding();
      assert.deepEqual(await see(), { sinceAt: new Date(START).toISOString() }, 'and says since when the user was away');
      takeHeld();
    `),
    ),
    t.test('a layout that is saved is told to every window, and one that cannot be read to the log', () =>
      underElectron(`
      const { layout } = await call('get-overview-layout', 'p1');
      assert.equal((await call('save-overview-layout', 'p1', layout, 0)).ok, true);
      assert.equal((await call('save-overview-layout', null, layout, 0)).ok, true);
      assert.deepEqual([await call('save-overview-layout', 'nope', layout, 0), events('overview-layout-changed')], [{ error: 'There is no such project.' }, [['p1'], [null]]]);
      database.prepare("UPDATE overview_layouts SET layout = 'x' WHERE projectId = 'p1'").run();
      assert.equal((await call('get-overview-layout', 'p1')).unreadable, true);
      assert.match(warned[0], /^\\[overview\\] the layout of project p1 cannot be read/);
    `),
    ),
  ]);
});
