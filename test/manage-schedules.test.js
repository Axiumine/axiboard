// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_schedules over testing/manage-app.js: the whole task is shown and the
// user says yes before it is made, changed, turned on or run.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { APP, SHOP, createManageApp, createWorld } = require('../testing/manage-app');
const { scheduleDetails } = require(srcPaths.file('src/main/manage/schedule-words'));

const task = (more = {}) => ({
  id: 's1',
  name: 'Digest',
  projectId: 'app',
  trackId: null,
  cwd: null,
  prompt: 'Summarise.',
  every: 'day',
  atHour: 9,
  atMinute: 5,
  weekday: null,
  cron: null,
  runAt: null,
  cli: null,
  enabled: true,
  sessionConfig: {},
  sourceFile: null,
  lastRunAt: null,
  paused: null,
  ...more,
});

function appWith({ settings, launch = async () => ({ sessionId: 'started' }) } = {}) {
  const world = createWorld(settings);
  world.schedules = [task()];
  const launches = [];
  Object.assign(world.handlers, {
    'create-schedule': (spec) => ({ schedule: { id: 'made', ...spec } }),
    'update-schedule': (id, patch) => {
      Object.assign(
        world.schedules.find((row) => row.id === id),
        patch,
      );
      return { ok: true };
    },
  });
  world.reply = () => true;
  const app = createManageApp(world, {
    launcher: {
      launch: async (request, extra) => {
        launches.push([request, extra]);
        return launch();
      },
    },
  });
  const use = (args) => app.use('update_schedules', args);
  const no = (args) => app.refused('update_schedules', args);
  return { ...app, use, no, launches, sent: (channel) => world.asked.filter(([name]) => name === channel), row: (id) => world.changes.get(id) };
}

const create = (more = {}) => ({ op: 'create', name: 'Nightly', prompt: ' Check the build. ', every: 'day', atHour: 2, ...more });
const values = (question) => Object.fromEntries(question.details.map((row) => [row.label, row.value]));

test('create shows the whole task, makes it after a yes and marks its prompt', async () => {
  const { use, world, sent, row } = appWith();
  const done = await use(create({ model: 'opus', effort: 'high' }));
  assert.deepEqual([done.scheduleId, done.folder, done.cli], ['made', APP, 'claude']);
  const [question] = world.questions;
  assert.equal(question.title, 'Create the scheduled task "Nightly"');
  assert.deepEqual(values(question), {
    Task: '"Nightly"',
    Project: '"App"',
    Folder: APP,
    When: 'every day at 02:00',
    CLI: 'claude',
    Model: 'opus',
    Effort: 'high',
    On: 'yes',
    Prompt: 'Check the build.',
  });
  assert.deepEqual(sent('create-schedule')[0][1], {
    name: 'Nightly',
    prompt: 'Check the build.',
    every: 'day',
    atHour: 2,
    cli: 'claude',
    sessionConfig: { claude: { model: 'opus', effort: 'high' } },
    projectId: 'app',
    trackId: 't1',
  });
  assert.deepEqual(world.marked, [['made', 'Check the build.']]);
  assert.deepEqual([row(done.changeId).op, row(done.changeId).targetType, row(done.changeId).confirmed], ['create_schedule', 'schedule', true]);
});

test('who does the work, in the settings, is not for a scheduled task: it is made with the CLI of the caller', async () => {
  const { use, sent } = appWith({ settings: { workSessionsProvider: 'codex', workSessionsModel: 'gpt-mine', workSessionsEffort: 'ultra' } });
  assert.equal((await use(create({ model: 'opus' }))).cli, 'claude');
  assert.deepEqual(sent('create-schedule')[0][1].sessionConfig, { claude: { model: 'opus' } });
});

test('create goes to the project and track named by name or id, or to a folder', async () => {
  const { use, no, sent } = appWith();
  await use(create({ project: 'shop', cli: 'codex', model: 'gpt-5' }));
  await use(create({ project: 'App', track: 't1' }));
  await use(create({ folder: SHOP }));
  const specs = sent('create-schedule').map(([, spec]) => [spec.projectId, spec.trackId, spec.cwd, spec.cli]);
  assert.deepEqual(specs, [
    ['shop', null, undefined, 'codex'],
    ['app', 't1', undefined, 'claude'],
    [undefined, undefined, SHOP, 'claude'],
  ]);
  assert.equal(await no(create({ folder: SHOP, project: 'Shop' })), 'A task with "folder" is a task of that folder: leave out "project" and "track".');
});

test('what create refuses before it asks', async () => {
  const { no, world } = appWith();
  const needs = '"create" needs "name", "prompt" and "every".';
  for (const key of ['name', 'prompt', 'every']) assert.equal(await no(create({ [key]: undefined })), needs);
  assert.equal(await no(create({ name: '  ' })), '"name" must not be blank.');
  assert.match(await no(create({ name: 'a\nb' })), /name/);
  assert.equal(await no(create({ prompt: ' \n ' })), '"prompt" must not be blank or contain NUL characters.');
  assert.match(await no(create({ prompt: '/review-sessions' })), /Only the user can make or run a review/);
  assert.deepEqual(world.questions, []);
});

test('a task is not made where it could not run', async () => {
  const off = appWith({ settings: { agentSessions: true } });
  off.world.projects.find((row) => row.id === 'shop').status = 'done';
  assert.match(await off.no(create({ folder: SHOP })), /is closed: reopen it first\.$/);
  off.world.tracks.app[0].status = 'done';
  assert.equal(await off.no(create({ track: 'Parser' })), 'The track Parser is done: reopen it first.');
});

test('a project that changed while the user was asked, or a handler that says no, makes nothing', async () => {
  const { no, world } = appWith();
  world.reply = () => {
    world.projects[0].name = 'Other';
    return true;
  };
  assert.match(await no(create()), /^The task changed after the user was asked/);
  world.reply = () => true;
  world.handlers['create-schedule'] = () => ({ error: 'Too many.' });
  assert.equal(await no(create()), 'Too many.');
  world.handlers['create-schedule'] = () => ({});
  assert.equal(await no(create()), 'Axiboard could not make this task.');
});

test('update shows the task as it would be and changes only what is named', async () => {
  const { use, world, row, sent } = appWith();
  world.schedules = [task({ sessionConfig: { claude: { effort: 'low' } } })];
  const done = await use({ op: 'update', id: 's1', name: 'Weekly', every: 'week', weekday: 1, model: 'opus', prompt: 'New.' });
  const shown = values(world.questions[0]);
  assert.equal(world.questions[0].title, 'Change the scheduled task "Digest"');
  assert.deepEqual([shown.Task, shown.When, shown.Model, shown.Effort, shown.Prompt], ['"Weekly"', 'every Monday at 09:05', 'opus', 'low', 'New.']);
  assert.deepEqual(sent('update-schedule')[0][2], { name: 'Weekly', prompt: 'New.', every: 'week', weekday: 1, sessionConfig: { claude: { effort: 'low', model: 'opus' } } });
  assert.deepEqual(world.marked, [['s1', 'New.']]);
  assert.equal(row(done.changeId).op, 'update_schedule');
  await use({ op: 'update', id: 's1', cli: 'codex' });
  assert.deepEqual(sent('update-schedule')[1][2], { cli: 'codex' });
  assert.equal(world.marked.length, 1);
});

test('what update refuses', async () => {
  const { no, world } = appWith();
  assert.equal(await no({ op: 'update' }), 'This "op" needs "id": read_axiboard "schedules" lists the tasks.');
  assert.equal(await no({ op: 'update', id: 'no' }), 'There is no scheduled task with the id "no".');
  assert.equal(await no({ op: 'update', id: 's1' }), '"update" needs something to change.');
  assert.match(await no({ op: 'update', id: 's1', project: 'Shop' }), /^A task keeps its place/);
  world.handlers['update-schedule'] = () => ({ error: 'Not saved.' });
  assert.equal(await no({ op: 'update', id: 's1', name: 'x' }), 'Not saved.');
});

test("a task with options of its own is the user's, but it can still be turned off", async () => {
  const { use, no, world, row } = appWith();
  world.schedules = [task({ sessionConfig: { claude: { permissionMode: 'bypassPermissions' } } })];
  for (const op of ['update', 'run']) assert.match(await no({ op, id: 's1', name: 'x' }), /only the user can change it/);
  const done = await use({ op: 'disable', id: 's1' });
  assert.deepEqual([row(done.changeId).confirmed, row(done.changeId).before, row(done.changeId).after], [false, { enabled: true }, { name: 'Digest', enabled: false }]);
  assert.deepEqual(world.questions, []);
  assert.match(await no({ op: 'enable', id: 's1' }), /only the user can change it/);
});

test('enable asks, and on or off already is left as it is', async () => {
  const { use, world, row } = appWith();
  assert.deepEqual(await use({ op: 'enable', id: 's1' }), { scheduleId: 's1', unchanged: true });
  await use({ op: 'disable', id: 's1' });
  assert.deepEqual(await use({ op: 'disable', id: 's1' }), { scheduleId: 's1', unchanged: true });
  const done = await use({ op: 'enable', id: 's1' });
  assert.equal(values(world.questions[0]).On, 'yes');
  assert.equal(world.schedules[0].enabled, true);
  assert.equal(row(done.changeId).op, 'enable_schedule');
});

test('a task that changed while the user was asked is left alone', async () => {
  const { no, world, sent } = appWith();
  world.schedules = [task({ enabled: false })];
  world.reply = () => {
    world.schedules = [task({ enabled: false, prompt: 'Else.' })];
    return true;
  };
  assert.match(await no({ op: 'enable', id: 's1' }), /^The task changed after the user was asked/);
  assert.deepEqual(sent('update-schedule'), []);
});

test('run starts it now as a session of the squad of the caller, with its prompt sent as text', async () => {
  const { use, world, launches, row } = appWith();
  const done = await use({ op: 'run', id: 's1' });
  assert.equal(world.questions[0].title, 'Run now the scheduled task "Digest"');
  assert.deepEqual([done.sessionId, done.folder, done.cli], ['started', APP, 'claude']);
  const [[request, extra]] = launches;
  assert.deepEqual([request.mode, request.projectPath, request.projectId, request.scheduleId, request.initialPrompt], ['new', APP, 'app', 's1', 'Task:\nSummarise.']);
  assert.deepEqual([extra.launch.launchedBy, extra.launch.squadId, extra.renewTrust], ['lead', 'squad', true]);
  assert.equal(row(done.changeId).op, 'run_schedule');
});

test('a task of a folder with no project runs there, for a caller with no squad', async () => {
  const { use, world, launches } = appWith();
  world.rows.get('lead').squadId = null;
  world.schedules = [task({ projectId: null, cwd: '/tmp/loose' })];
  world.settings.agentSessionsRead = 'all';
  await use({ op: 'run', id: 's1' });
  assert.deepEqual([launches[0][0].projectId, launches[0][1].launch.squadId], [null, 'new-squad']);
});

test('run respects the limits and says why a start failed', async () => {
  const full = appWith({ settings: { agentSessionsMaxChildren: 0 } });
  assert.ok(await full.no({ op: 'run', id: 's1' }));
  assert.deepEqual(full.launches, []);
  const broken = appWith({ launch: async () => ({ error: 'no CLI', sessionId: '' }) });
  assert.equal(await broken.no({ op: 'run', id: 's1' }), 'no CLI');
});

test('a task of another project is not seen', async () => {
  const { no, use, world } = appWith();
  world.schedules = [task({ projectId: 'shop' }), task({ id: 'mine', projectId: null, cwd: APP, enabled: false }), task({ id: 'far', projectId: null, cwd: '/tmp/far' })];
  assert.match(await no({ op: 'disable', id: 's1' }), /^Sessions can change their own project only/);
  assert.deepEqual(await use({ op: 'disable', id: 'mine' }), { scheduleId: 'mine', unchanged: true });
  assert.match(await no({ op: 'disable', id: 'far' }), /^Sessions can change their own project only/);
});

test('the words of a task say when it runs and what it waits for', () => {
  const words = (more) => Object.fromEntries(scheduleDetails({ schedule: task(more), project: null, folder: APP, cli: 'codex' }).map((row) => [row.label, row.value]));
  const when = (every, more) => words({ every, ...more }).When;
  assert.equal(when('15min'), 'every 15 minutes');
  assert.equal(when('30min'), 'every 30 minutes');
  assert.equal(when('hour'), 'every hour, at minute 05');
  assert.equal(when('weekdays'), 'Monday to Friday at 09:05');
  assert.equal(when('week'), 'every Sunday at 09:05');
  assert.equal(when('once', { runAt: '2027-01-01T00:00:00.000Z' }), 'once, at 2027-01-01T00:00:00.000Z');
  assert.equal(when('cron', { cron: '0 * * * *' }), 'by the cron line 0 * * * *');
  assert.equal(when('later', { atHour: null }), 'later');
  const shown = words({
    enabled: false,
    sourceFile: '/tmp/schedule-x.md',
    sessionConfig: { codex: { codexModel: 'm', codexEffort: '', sandbox: 'none' } },
    condition: { commits: true, checks: true, pulls: true, command: 'curl x' },
  });
  assert.deepEqual([shown.Model, shown.Effort, shown.On, shown['Reads the file'], shown['Waits for'], shown['Checks with the command']], ['m', undefined, 'no', '/tmp/schedule-x.md', 'new commits, failed checks, updated pull requests', 'curl x']);
  assert.match(shown['Its own options'], /sandbox/);
  const bare = words({ condition: { commits: false, checks: false, pulls: false, command: null }, sessionConfig: undefined });
  assert.deepEqual([bare['Waits for'], bare['Checks with the command'], bare.Model], [undefined, undefined, undefined]);
  assert.equal(
    scheduleDetails({ schedule: task(), project: 'App', folder: APP, cli: 'other' }).some((row) => row.label === 'Model'),
    false,
  );
});

test('a task of a folder outside every project, by a caller outside every project', async () => {
  const { use, world, row } = appWith();
  world.rows.get('lead').projectId = null;
  for (const session of [world.cached.get('lead'), world.live.get('lead')]) session.projectPath = '/tmp/loose';
  delete world.live.get('lead').runtime;
  const made = await use(create());
  assert.deepEqual([made.folder, made.cli, row(made.changeId).projectId, row(made.changeId).targetProjectId], ['/tmp/loose', 'claude', null, null]);
  world.schedules = [task({ projectId: null, cwd: '/tmp/loose', enabled: false })];
  assert.equal(row((await use({ op: 'update', id: 's1', name: 'x' })).changeId).targetProjectId, null);
  assert.equal(row((await use({ op: 'enable', id: 's1' })).changeId).targetProjectId, null);
  assert.equal(row((await use({ op: 'run', id: 's1' })).changeId).targetProjectId, null);
});

test('a task whose time cannot be kept is not changed', async () => {
  const { no, world } = appWith();
  world.schedules = [task({ every: 'once', runAt: null })];
  assert.ok(await no({ op: 'update', id: 's1', name: 'x' }));
});

test('a task with no folder written is looked for in no project', async () => {
  const { use, world, launches } = appWith({ settings: { agentSessionsRead: 'all' } });
  world.schedules = [task({ projectId: null, cwd: null })];
  await use({ op: 'run', id: 's1' });
  assert.equal(launches[0][0].projectId, null);
});

/** The rules and the start alone, over what a test says of the app. */
test('where a task cannot run, and a start for a caller that is gone', async () => {
  const { createScheduleRules } = require(srcPaths.file('src/main/manage/schedule-rules'));
  const { createRunSchedule } = require(srcPaths.file('src/main/manage/run-schedule'));
  const where = { context: { target: { projectPath: APP } }, tools: true, on: true };
  const rules = createScheduleRules({
    app: { schedules: () => [] },
    projects: { listProjects: () => [], listTracks: () => [], resolveScheduleContext: () => where.context },
    reads: {},
    scope: {},
    projectByFolder: () => null,
    settingsFor: () => ({ agentSessions: where.tools }),
    isCliEnabled: () => where.on,
    refuse: (message) => {
      throw new Error(message);
    },
  });
  const placed = () => rules.placed({ projectId: null, trackId: null, cwd: APP, cli: null });
  assert.deepEqual(placed(), { project: null, folder: APP, cli: 'claude' });
  where.on = false;
  assert.throws(placed, /claude is turned off/);
  where.tools = false;
  assert.throws(placed, /turned off for this folder/);
  where.context = { error: 'No such folder.' };
  assert.throws(placed, /No such folder/);

  const folders = [];
  const limits = { refusalFor: () => null, quotaRefusal: async () => null };
  const run = createRunSchedule({
    runningSession: () => null,
    settingsFor: (folder) => {
      folders.push(folder);
      return {};
    },
    db: { getMeta: () => null },
    newId: () => 'squad',
    limits,
    refuse: (message) => {
      throw new Error(message);
    },
    squadLinks: { chooseName: () => 'dev', join: () => {} },
    live: { noteStarted: (id) => id },
    launcher: { launch: async () => ({ sessionId: 'new' }) },
  });
  await run({ id: 'gone' }, task(), { project: null, folder: APP, cli: 'claude' });
  assert.deepEqual(folders, [APP, APP]);
  limits.quotaRefusal = async (cli, projectId) => `${cli} of ${projectId} is at its usage limit`;
  await assert.rejects(run({ id: 'gone' }, task(), { project: { id: 'app' }, folder: APP, cli: 'claude' }), /^Error: claude of app is at its usage limit$/);
});

test('a time with no hour reads as midnight', () => {
  const [when] = scheduleDetails({ schedule: task({ atHour: null, atMinute: null }), project: null, folder: APP, cli: 'claude' }).filter((row) => row.label === 'When');
  assert.equal(when.value, 'every day at 00:00');
});

test('a session that is not open makes no task', async () => {
  const { createUpdateSchedules } = require(srcPaths.file('src/main/manage/update-schedules'));
  const update = createUpdateSchedules({
    app: { schedules: () => [] },
    projects: {},
    runningSession: () => null,
    refuse: (message) => {
      throw new Error(message);
    },
  });
  await assert.rejects(update({ id: 'lead' }, create()), /not open in Axiboard/);
});
