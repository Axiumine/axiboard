// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task that starts by itself from what others can write, in a mode that asks nothing: which tasks and which modes
// they are, whose yes counts and for how long, and the tasks that were there before.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { appPageEvent } = require('../testing/app-page-event');
const { setup } = require('../testing/projects-fixture');
const { launchRig } = require('./helpers/agent-launch-rig');

const projects = require(paths.file('projects'));
const { createCheckStore } = require(paths.file('src/main/schedules/check-store.ts'));
const { register } = require(paths.file('src/main/ipc/schedules.ts'));
const { agentPolicy, starterOf } = require(paths.file('src/main/agents/launch-policy.ts'));
const { createGuarded } = require(paths.file('src/main/app/guarded.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));
const { asksNothing, writtenByOthers } = require(paths.file('shared/src/schedule-bypass.ts'));
const { resolveOptions } = require(paths.file('shared/src/session-config.ts'));
const { startPermissions } = require(paths.file('src/renderer/views/unattended/start-permissions.ts'));

const NONE = { commits: false, checks: false, pulls: false, command: null };
const COMMITS = { ...NONE, commits: true };
const PULLS = { ...NONE, pulls: true };
const COMMAND = { ...NONE, command: 'tickets check' };

test('others write the pull requests and what a command prints, not the commits and the checks', () => {
  for (const own of [null, undefined, COMMITS, { ...NONE, checks: true }, { ...COMMITS, command: '  ' }]) assert.equal(writtenByOthers(own), null, JSON.stringify(own));
  const told = [PULLS, COMMAND, { ...PULLS, command: 'tickets check' }, { ...NONE, command: 'other' }].map(writtenByOthers);
  assert.equal(new Set(told).size, 4);
  assert.ok(!told.includes(null));
  assert.equal(writtenByOthers({ ...COMMAND, commits: true, command: ' tickets check ' }), writtenByOthers(COMMAND), 'what others do not write is no part of it');
});

test('each CLI has its own way to ask nothing', () => {
  const asks = [
    {},
    { permissionMode: null },
    { permissionMode: 'auto' },
    { permissionMode: 'dontAsk' },
    { dangerouslySkipPermissions: false },
    { codexSandbox: 'workspace-write', codexApproval: 'never' },
    { customArgs: '--allow-dangerously-skip-permissions' },
    { customArgs: '--full-auto --auto-review --yolo-mode' },
    { customArgs: '-s workspace-write' },
  ];
  for (const options of asks) assert.equal(asksNothing('claude', options), false, JSON.stringify(options));
  const silent = [
    { permissionMode: 'bypassPermissions' },
    { permissionMode: 'default', dangerouslySkipPermissions: true },
    { codexSandbox: 'danger-full-access', codexApproval: 'on-request' },
    { permissionMode: 'default', customArgs: '--verbose --dangerously-skip-permissions' },
    { customArgs: '--permission-mode bypassPermissions' },
    { customArgs: '--search --dangerously-bypass-approvals-and-sandbox' },
    { customArgs: '--yolo' },
    { customArgs: '-s danger-full-access' },
    { customArgs: '-c sandbox_mode="danger-full-access"' },
    { customArgs: '--print-logs --auto' },
  ];
  for (const options of silent) assert.equal(asksNothing('claude', options), true, JSON.stringify(options));
});

test('OpenCode allows everything on its own, with no mode that asks, but for a read-only session', () => {
  for (const options of [{}, { dangerouslySkipPermissions: false }, { dangerouslySkipPermissions: true }]) assert.equal(asksNothing('opencode', options), true, JSON.stringify(options));
  assert.equal(asksNothing('opencode', { agentReadOnly: true }), false);
});

/** A store over a table as it was before the yes, with the tasks of then. */
function olderDatabase(tasks) {
  const database = memoryDatabase();
  createScheduleTables(database);
  database.exec(`CREATE TABLE schedule_checks (scheduleId TEXT PRIMARY KEY, condition TEXT NOT NULL, state TEXT, awaiting TEXT,
    checkedAt TEXT, checkedText TEXT, runDay TEXT, runCount INTEGER NOT NULL DEFAULT 0)`);
  for (const [id, condition] of Object.entries(tasks)) database.prepare('INSERT INTO schedule_checks (scheduleId, condition) VALUES (?, ?)').run(id, JSON.stringify(condition));
  return database;
}

test('the tasks there before stay as they are, once: no later one gets the yes the same way', () => {
  const database = olderDatabase({ old: COMMAND, commits: COMMITS });
  const store = createCheckStore(database);
  assert.equal(store.get('old').bypassAllowed, true);
  store.saveCondition('new', COMMAND);
  // As an older version that is put back writes one.
  database.prepare('INSERT INTO schedule_checks (scheduleId, condition) VALUES (?, ?)').run('older', JSON.stringify(PULLS));
  const again = createCheckStore(database);
  assert.deepEqual(
    ['old', 'new', 'older'].map((id) => again.get(id).bypassAllowed),
    [true, undefined, undefined],
  );
  store.saveCondition('commits', PULLS);
  assert.equal(store.get('commits').bypassAllowed, undefined, 'it waited for nothing of others: there was no yes to keep');
});

test('a yes is for what the task waits for: it stays while that does, and never comes back by itself', () => {
  const database = memoryDatabase();
  createScheduleTables(database);
  const store = createCheckStore(database);
  store.saveCondition('t', COMMAND);
  assert.equal(store.allowBypass('t', PULLS, true), false, 'another condition than the one saved');
  assert.equal(store.allowBypass('gone', COMMAND, true), false);
  assert.equal(store.get('t').bypassAllowed, undefined);
  store.keep('t', { '': { command: 'seen' } });
  assert.equal(store.allowBypass('t', COMMAND, true), true);
  assert.deepEqual(store.row('t').state, { '': { command: 'seen' } }, 'what was seen is not forgotten: the same ticket is still news');
  store.saveCondition('t', { ...COMMAND, commits: true });
  assert.equal(store.get('t').bypassAllowed, true);
  for (const other of [{ ...NONE, command: 'other' }, PULLS, null]) {
    store.saveCondition('t', other);
    store.saveCondition('t', COMMAND);
    assert.equal(store.get('t').bypassAllowed, undefined, JSON.stringify(other));
    store.allowBypass('t', COMMAND, true);
  }
  store.allowBypass('t', COMMAND, false);
  assert.equal(store.get('t').bypassAllowed, undefined, 'taken back');
});

/** The channels over the real tasks. */
function channels(t) {
  const database = memoryDatabase();
  createScheduleTables(database);
  const fixture = setup({ database });
  t.after(fixture.cleanup);
  const handlers = new Map();
  register({ handle: (channel, fn) => handlers.set(channel, fn), on() {} }, createGuarded({ error() {} }), () => ({ projects, testCheck: () => null }));
  const { schedule } = projects.createSchedule({ name: 'Tickets', prompt: 'x', cwd: fixture.root, every: 'hour', atMinute: 0, condition: COMMAND, bypassAllowed: true });
  return { id: schedule.id, call: (channel, event, ...args) => handlers.get(channel)(event, ...args), allowed: () => projects.listSchedules()[0].bypassAllowed ?? false, told: fixture.notifications };
}

test('only the user gives the yes: a window or the interface of Axiboard Server, never a session, a phone or another page', async (t) => {
  const { id, call, allowed, told } = channels(t);
  assert.equal(allowed(), false, 'a field of the task does not give it');
  await call('update-schedule', appPageEvent(), id, { name: 'Tickets', bypassAllowed: true });
  assert.equal(allowed(), false);
  for (const event of [null, undefined, appPageEvent({ type: 'webview' }), appPageEvent({ url: 'https://example.com/' })]) {
    assert.match((await call('allow-schedule-bypass', event, id, COMMAND, true)).error, /Only you/);
  }
  assert.equal(allowed(), false);
  const before = told();
  assert.deepEqual(await call('allow-schedule-bypass', appPageEvent(), id, COMMAND, true), { ok: true });
  assert.equal(allowed(), true);
  assert.equal(told(), before + 1);
  assert.deepEqual(await call('allow-schedule-bypass', {}, id, COMMAND, 'yes'), { ok: true });
  assert.equal(allowed(), false, 'anything but true takes it back');
  assert.match((await call('allow-schedule-bypass', {}, id, PULLS, true)).error, /changed/);
});

const MODES = [{}, { permissionMode: 'default' }, { permissionMode: 'auto' }, { permissionMode: 'bypassPermissions' }, { dangerouslySkipPermissions: true }, { codexSandbox: 'read-only' }, { codexSandbox: 'danger-full-access' }, { codexApproval: 'never' }];
const CLIS = ['claude', 'codex', 'opencode'];

/** The choices a CLI has among these. */
const of = (cli, mode) => Object.fromEntries(Object.entries(mode).filter(([key]) => key in resolveOptions(cli)));

const STARTS = CLIS.flatMap((cli) => MODES.flatMap((folder) => MODES.flatMap((own) => [null, ...MODES].map((agent) => ({ cli, folder, own: of(cli, own), agent })))));

test('the dialog of a task foresees the permissions its launch gives it, with an agent and without', () => {
  for (const { cli, folder, own, agent } of STARTS) {
    const options = resolveOptions(cli, folder, own);
    const profile = agent && { cli, model: '', effort: '', permissions: agent };
    const starter = starterOf({ scheduleId: 't' }, { by: 'user', permissions: agent ?? {}, toolLimit: null });
    const launched = profile ? agentPolicy({ options: { ...options, agentOverrides: own }, cli, profile, saved: null, starter }).options : options;
    assert.equal(asksNothing(cli, startPermissions({ cli, agent: profile ?? undefined, options, own })), asksNothing(cli, launched), JSON.stringify({ cli, folder, own, agent }));
  }
});

/** A mode of Claude Code's that is chosen puts Dangerous Skip away with it, as the form does. */
const chosen = (own) => (own.permissionMode ? { ...own, dangerouslySkipPermissions: false } : own);

/** On Codex, in a folder in Bypass Approvals and Sandbox, these agents are no stricter than it: it stays, and the dialog may not say so. */
const isAsWide = (agent) => agent?.codexApproval === 'never' || agent?.codexSandbox === 'danger-full-access';

test('a task whose prompt a session wrote is not held where the dialog has no box for the yes', () => {
  const starter = starterOf({ scheduleId: 't' }, { by: 'session', permissions: {}, toolLimit: null });
  const stuck = STARTS.filter(({ cli, folder, own: given, agent }) => {
    if (isAsWide(agent)) return false;
    const own = chosen(given);
    const options = resolveOptions(cli, folder, own);
    const profile = { cli, model: '', effort: '', permissions: agent ?? {} };
    const launched = agentPolicy({ options: { ...options, agentOverrides: own }, cli, profile, saved: null, starter }).options;
    return asksNothing(cli, launched) && !asksNothing(cli, startPermissions({ cli, agent: profile, options, own }));
  });
  assert.deepEqual(stuck, []);
});

test('the options of a scheduled start are those its agent leaves it', (t) => {
  const approval = { by: 'user', permissions: { permissionMode: 'bypassPermissions' }, toolLimit: null };
  const rig = launchRig({
    scheduled: {
      free: { profileId: 'free', approval },
      theirs: { profileId: 'free', approval: { ...approval, by: 'session' } },
      held: { profileId: 'careful', approval: { ...approval, permissions: { permissionMode: 'default' } } },
      own: { profileId: 'careful', approval, config: { claude: { permissionMode: 'bypassPermissions' } } },
      none: { profileId: null, approval: null },
      gone: { profileId: 'deleted', approval },
    },
  });
  t.after(rig.close);
  rig.add('free', { permissions: { permissionMode: 'bypassPermissions' } });
  rig.add('careful', { permissions: { permissionMode: 'default' } });
  const folder = { permissionMode: 'auto', dangerouslySkipPermissions: false };
  const mode = (id, options = folder, cli = 'claude') => asksNothing(cli, rig.launches.scheduledOptions(id, cli, options));
  assert.equal(mode('free'), true);
  assert.equal(mode('theirs'), false, 'a session cannot widen what the folder says');
  assert.equal(mode('held', { permissionMode: 'bypassPermissions' }), false);
  assert.equal(mode('own'), true, "the task's own choice goes over the agent's");
  for (const id of ['none', 'gone', 'missing']) assert.deepEqual(rig.launches.scheduledOptions(id, 'claude', folder), folder);
  assert.deepEqual(rig.launches.scheduledOptions('free', 'other', folder), folder);
  const { createAgentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
  assert.deepEqual(createAgentLaunches().scheduledOptions('free', 'claude', folder), folder, 'before the app connects them');
});
