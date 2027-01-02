// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_axiboard, part by part: what a session is told of itself, of the user's
// screen, of the projects, and of the app's notifications, figures and plans.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession, createManageApp, createWorld } = require('../testing/manage-app');

const GB = 1024 ** 3;
const MB = 1024 ** 2;

test('without parts it tells who you are and how the projects are', async () => {
  const app = createManageApp();
  assert.deepEqual(Object.keys(await app.use('read_axiboard')), ['me', 'overview']);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- "secrets" is an unknown part name that the tool must refuse, not a credential
  assert.equal(await app.refused('read_axiboard', { parts: ['secrets'] }), '"parts" must be a list of 1 to 9 of me, screen, overview, waiting, notifications, resources, quota, clis, schedules.');
});

test('me: who started the session, what it may read, and how many it may still start', async () => {
  const world = createWorld();
  addSession(world, 'timed', { scheduleId: 'every-day' });
  addSession(world, 'remote', { launchedBy: 'user:phone' });
  addSession(world, 'spoken', { launchedBy: 'user:voice' });
  const app = createManageApp(world);
  const lead = await app.part('me');
  assert.deepEqual([lead.sessionId, lead.projectName, lead.track, lead.startedBy, lead.reads, lead.mayStart, lead.whyNot], ['lead', 'App', 'Parser', 'the user', 'squad', 5, undefined]);
  const child = await app.part('me', 'child');
  assert.deepEqual([child.startedBy, child.launchedBy, child.mayStart], ['a session', 'lead', 6]);
  assert.equal((await app.part('me', 'timed')).startedBy, 'a schedule');
  const remote = await app.part('me', 'remote');
  assert.deepEqual([remote.startedBy, remote.launchedBy], ['the user, from the phone', null]);
  assert.equal((await app.part('me', 'spoken')).startedBy, 'the user, by voice');
  world.settings.agentSessionsMaxDepth = 1;
  const deep = await app.part('me', 'child');
  assert.deepEqual([deep.mayStart, deep.whyNot], [0, 'Sessions started this deep cannot start more (limit 1).']);
  assert.equal((await app.part('me', 'remote')).whyNot, undefined, "the user's own, wherever it was started from");
});

test('screen: what the user has in front, named only as far as the session may know it', async () => {
  const world = createWorld();
  const app = createManageApp(world);
  assert.deepEqual(await app.part('screen'), { view: 'none' }, 'no window');
  world.place = { view: 'session', sessionId: 'neighbour' };
  assert.deepEqual(await app.part('screen'), { view: 'session', sessionId: 'neighbour', title: 'Title of neighbour', project: 'App' });
  world.place = { view: 'session', sessionId: 'stranger' };
  assert.deepEqual(await app.part('screen'), { view: 'session', sessionId: 'stranger', project: 'Shop' });
  world.settings.agentSessionsRead = 'all';
  assert.equal((await app.part('screen')).title, 'Title of stranger');
  world.place = { view: 'project', projectId: 'shop', tab: 'plan' };
  assert.deepEqual(await app.part('screen'), { view: 'project', project: 'Shop', tab: 'plan' });
  world.place = { view: 'settings' };
  assert.deepEqual(await app.part('screen'), { view: 'settings' });
});

test('overview: each open project with what is not zero', async () => {
  const world = createWorld();
  Object.assign(world.live.get('child'), { busy: true });
  Object.assign(world.live.get('stranger'), { attention: true });
  addSession(world, 'loose', { project: null, folder: '/Users/demo/loose' });
  addSession(world, 'shell', { live: { type: 'terminal' } });
  world.unread = ['neighbour', 'gone'];
  world.tasks = [
    { projectPath: '/Users/demo/app-api', label: 'dev' },
    { projectPath: '/Users/demo/elsewhere', label: 'x' },
  ];
  world.plans.shop = {
    phases: [
      { id: 'a', title: 'A', done: false },
      { id: 'b', title: 'B', done: false, archivedAt: 'x' },
    ],
    todos: [{ id: 't', text: 'x', done: false }],
  };
  const app = createManageApp(world);
  assert.deepEqual(await app.part('overview'), [
    { project: 'App', projectId: 'app', openSessions: 3, working: 1, unread: 1, runningTasks: 1 },
    { project: 'Shop', projectId: 'shop', openSessions: 1, waiting: 1, openPhases: 1, openTodos: 1 },
  ]);
  world.plans.shop = { error: 'The plan cannot be read.' };
  assert.deepEqual((await app.part('overview'))[1], { project: 'Shop', projectId: 'shop', openSessions: 1, waiting: 1 });
  world.plans = undefined;
  assert.equal((await createManageApp(world).part('overview')).length, 2, 'and without the plans');
});

test('overview: who awaits something else than the user is counted apart, and is neither at work nor waiting', async () => {
  const world = createWorld();
  Object.assign(world.live.get('child'), { awaiting: { since: 1, until: 2, for: [{ kind: 'session', sessionId: 'lead' }] } });
  const [app] = await createManageApp(world).part('overview');
  assert.deepEqual(app, { project: 'App', projectId: 'app', openSessions: 3, awaiting: 1 });
});

test('waiting: the sessions that wait for the user and what kind of thing each asks; of others only how many', async () => {
  const world = createWorld();
  for (const id of ['neighbour', 'stranger', 'child']) world.live.get(id).attention = true;
  world.alerts = [
    { sessionId: 'neighbour', kind: 'attention', body: 'Needs permission to use Bash', at: Date.UTC(2026, 0, 5, 9) },
    { sessionId: 'child', kind: 'finished', body: 'Finished', at: 1 },
  ];
  const app = createManageApp(world);
  assert.deepEqual(await app.part('waiting'), {
    sessions: [
      { sessionId: 'child', title: 'Title of child', project: 'App' },
      { sessionId: 'neighbour', title: 'Title of neighbour', project: 'App', asks: 'Needs permission to use Bash', since: '2026-01-05T09:00:00.000Z' },
    ],
    inOtherProjects: 1,
  });
  world.settings.agentSessionsRead = 'all';
  const all = await app.part('waiting');
  assert.deepEqual([all.sessions.length, all.inOtherProjects], [3, 0]);
});

test('notifications: the unread ones it may read, newest first, cut, and never what a device sent', async () => {
  const world = createWorld();
  const one = (id, sessionId, kind, extra = {}) => ({ id, sessionId, kind, title: `N${id}`, body: '', session: sessionId, project: 'App', lastAt: Date.UTC(2026, 0, 5), ...extra });
  world.notifications = [one(1, 'child', 'agent', { body: 'x'.repeat(600) }), one(2, 'neighbour', 'message', { body: 'secret plan' }), one(3, 'neighbour', 'finished', { body: 'Finished' }), one(4, 'stranger', 'attention'), one(5, '', 'sent', { body: 'from my phone' })];
  const app = createManageApp(world);
  const squad = await app.part('notifications');
  assert.deepEqual([squad.items.map((item) => item.title), squad.notShown], [['N1', 'N3'], 2]);
  assert.deepEqual(squad.items[0], { title: 'N1', body: `${'x'.repeat(500)}…`, kind: 'agent', sessionId: 'child', session: 'child', project: 'App', at: '2026-01-05T00:00:00.000Z' });
  world.settings.agentSessionsRead = 'project';
  assert.deepEqual(
    (await app.part('notifications')).items.map((item) => item.title),
    ['N1', 'N2', 'N3'],
  );
  world.settings.agentSessionsRead = 'all';
  assert.deepEqual(
    (await app.part('notifications')).items.map((item) => item.title),
    ['N1', 'N2', 'N3', 'N4'],
  );
  world.notifications = Array.from({ length: 30 }, (_, i) => one(i, 'child', 'agent'));
  const many = await app.part('notifications');
  assert.deepEqual([many.items.length, many.notShown], [20, 10]);
});

test('resources: the heaviest sessions and tasks, and never a command line', async () => {
  const world = createWorld();
  const owner = (extra, rssBytes, cpu = 1.26) => ({ rssBytes, cpu, processCount: 2, processes: [{ command: 'claude "a secret prompt"' }], ...extra });
  world.handlers['get-process-usage'] = {
    totalMemBytes: 32 * GB,
    usedMemBytes: 20 * GB,
    axiboard: { rssBytes: 3 * GB },
    app: { rssBytes: 500 * MB, cpu: 2 },
    owners: [owner({ kind: 'session', id: 'child' }, 900 * MB), owner({ kind: 'session', id: 'stranger' }, 800 * MB, null), owner({ kind: 'task', label: 'dev', projectPath: '/Users/demo/app' }, 10 * MB)],
  };
  const app = createManageApp(world);
  const resources = await app.part('resources');
  assert.deepEqual(resources, {
    computer: { memoryGB: 32, usedGB: 20 },
    axiboardMB: 3072,
    heaviest: [
      { sessionId: 'child', title: 'Title of child', project: 'App', memoryMB: 900, cpuPercent: 1.3 },
      { sessionId: 'stranger', project: 'Shop', memoryMB: 800 },
      { task: 'dev', project: 'App', memoryMB: 10, cpuPercent: 1.3 },
    ],
  });
  assert.equal(JSON.stringify(resources).includes('secret'), false);
  world.handlers['get-process-usage'].owners = [owner({ kind: 'task', label: 'elsewhere', projectPath: '/Users/demo/elsewhere' }, MB, null), owner({ kind: 'task', label: 'nowhere' }, MB, null), owner({ kind: 'session', id: 'unknown' }, MB, null)];
  assert.deepEqual((await app.part('resources')).heaviest, [
    { task: 'elsewhere', memoryMB: 1 },
    { task: 'nowhere', memoryMB: 1 },
    { sessionId: 'unknown', memoryMB: 1 },
  ]);
});

test("quota: what is used of the session's own Claude account and of Codex, or why it is not known", async () => {
  const world = createWorld();
  world.handlers = {
    'get-claude-accounts': (id) => ({
      accounts: [
        { id: 'default', label: '~/.claude' },
        { id: 'work', label: '~/.claude-work' },
      ],
      current: id === 'lead' ? 'work' : 'default',
    }),
    'get-usage': (account) => ({ limits: [{ label: `Session of ${account}`, percent: 40, reset: '7am (CET)', severity: 'normal' }] }),
    'get-codex-usage': () => ({ _error: true, message: 'Codex did not answer in time.' }),
  };
  const app = createManageApp(world);
  assert.deepEqual(await app.part('quota'), {
    claude: { account: '~/.claude-work', limits: [{ what: 'Session of work', usedPercent: 40, resets: '7am (CET)' }] },
    codex: { problem: 'Codex did not answer in time.' },
  });
  await app.part('quota');
  assert.equal(world.asked.filter(([channel]) => channel === 'get-codex-usage').length, 1, 'Codex is asked once a minute at most');
  world.handlers['get-claude-accounts'] = { accounts: [{ id: 'default', label: '~/.claude' }], current: 'default' };
  world.handlers['get-usage'] = { _error: true, message: 'Not signed in' };
  assert.deepEqual((await app.part('quota')).claude, { problem: 'Not signed in' });
  world.handlers['get-usage'] = { limits: [{ label: 'Weekly', percent: 0, reset: null }] };
  assert.deepEqual((await app.part('quota')).claude, { limits: [{ what: 'Weekly', usedPercent: 0 }] });
  world.handlers['get-usage'] = { _error: true };
  assert.deepEqual((await app.part('quota')).claude, { problem: 'It could not be read.' });
  world.handlers['get-usage'] = {};
  assert.deepEqual((await app.part('quota')).claude, { problem: 'Nothing is known: the CLI is turned off, or not signed in.' });
});

test('clis: which are on, with the models and the efforts start_session takes', async () => {
  const world = createWorld();
  world.handlers = {
    'get-harnesses': [
      { id: 'claude', label: 'Claude Code', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
      { id: 'opencode', label: 'OpenCode', enabled: false },
    ],
    'get-codex-models': [
      { slug: 'gpt-a', efforts: ['low', 'high'], visible: true },
      { slug: 'hidden', efforts: [], visible: false },
    ],
  };
  const [claude, codex, opencode] = await createManageApp(world).part('clis');
  assert.deepEqual([claude.cli, claude.on, claude.models], ['claude', true, ['fable', 'opus', 'sonnet']]);
  assert.ok(claude.efforts.includes('xhigh'));
  assert.deepEqual(codex, { cli: 'codex', on: true, models: [{ model: 'gpt-a', efforts: ['low', 'high'] }] });
  assert.deepEqual(opencode, { cli: 'opencode', on: false });
});

test('schedules: those of the project and of its folders, without their options', async () => {
  const world = createWorld();
  const schedule = (id, extra) => ({ id, name: id, projectId: 'app', trackId: null, cwd: null, prompt: 'Do it', every: 'day', atHour: 11, atMinute: 0, cli: null, enabled: true, paused: null, sessionConfig: {}, sourceFile: null, lastRunAt: null, ...extra });
  world.schedules = [
    schedule('daily', { trackId: 't1', prompt: 'p'.repeat(400), cli: 'codex', lastRunAt: '2026-01-04T11:00:00.000Z' }),
    schedule('file', { projectId: null, cwd: '/Users/demo/app-api/src', enabled: false, paused: 'off', sessionConfig: { claude: { preLaunchCmd: 'export TOKEN=secret' } }, sourceFile: '/Users/demo/app-api/.claude/commands/schedule-x.md' }),
    schedule('shops', { projectId: 'shop' }),
    schedule('elsewhere', { projectId: null, cwd: '/Users/demo/elsewhere' }),
  ];
  const app = createManageApp(world);
  const own = await app.part('schedules');
  assert.equal(JSON.stringify(own).includes('secret'), false);
  assert.deepEqual(own.items, [
    { id: 'daily', name: 'daily', project: 'App', track: 'Parser', runs: 'every day at 11:00 AM', next: '2026-01-05T11:00:00.000Z', lastRun: '2026-01-04T11:00:00.000Z', cli: 'codex', prompt: `${'p'.repeat(300)}…` },
    { id: 'file', name: 'file', folder: '/Users/demo/app-api/src', runs: 'every day at 11:00 AM', paused: 'off', prompt: 'Do it', ownOptions: true, fromFile: '/Users/demo/app-api/.claude/commands/schedule-x.md' },
  ]);
  assert.equal(own.inOtherProjects, 2);
  world.settings.agentSessionsRead = 'all';
  world.schedules[3] = { ...world.schedules[3], cwd: null };
  assert.deepEqual([(await app.part('schedules')).items.length, (await app.part('schedules')).inOtherProjects], [4, 0]);
});

test('schedules: a one-shot says when it runs, has its next run until it has run, and then none', async () => {
  const world = createWorld();
  const runAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  runAt.setSeconds(0, 0);
  const once = (id, extra) => ({ id, name: id, projectId: 'app', trackId: null, cwd: null, prompt: 'Do it', every: 'once', runAt: runAt.toISOString(), atHour: null, atMinute: null, cli: null, enabled: true, paused: null, sessionConfig: {}, sourceFile: null, lastRunAt: null, ...extra });
  world.schedules = [once('later'), once('done', { lastRunAt: runAt.toISOString() })];
  const [later, done] = (await createManageApp(world).part('schedules')).items;
  const day = runAt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  assert.deepEqual([later.runs, later.next], [`once on ${day} at ${runAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`, runAt.toISOString()]);
  assert.equal(done.next, undefined);
  assert.equal(done.lastRun, runAt.toISOString());
});

test('a part that cannot be read says so, and the others are there', async () => {
  const world = createWorld();
  world.handlers['get-harnesses'] = () => {
    throw new Error('/Users/demo/secret');
  };
  const app = createManageApp(world);
  const answer = await app.use('read_axiboard', { parts: ['clis', 'me'] });
  assert.deepEqual(answer.clis, { problem: 'Axiboard could not read this now.' });
  assert.equal(answer.me.sessionId, 'lead');
  assert.match(String(world.errors[0]), /clis/);
});
