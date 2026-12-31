// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_tasks and run_task over testing/manage-app.js: what is shown, what the
// user is asked, and that only the command they saw runs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { APP, SHOP, createManageApp, createWorld } = require('../testing/manage-app');
const { createReadTasks } = require(srcPaths.file('src/main/manage/read-tasks'));
const { createRunTask } = require(srcPaths.file('src/main/manage/run-task'));

const API = '/Users/demo/app-api';

const task = (label, more = {}) => ({
  label,
  type: 'shell',
  supported: true,
  executable: 'npm',
  args: ['run', label],
  useShell: false,
  cwd: APP,
  env: {},
  dependsOn: [],
  dependsOrder: 'parallel',
  isBackground: false,
  ...more,
});

/** The world with tasks in App's two folders, and the handlers of the task manager. */
function appWith(settings) {
  const world = createWorld(settings);
  world.taskFiles = { [APP]: [task('dev'), task('test')], [API]: [task('serve', { cwd: API })], [SHOP]: [task('shop', { cwd: SHOP })] };
  const runs = new Map();
  const key = (folder, label) => `${folder}|${label}`;
  Object.assign(world.handlers, {
    'list-project-tasks': (folder) => ({ tasks: (world.taskFiles[folder] ?? []).map((one) => ({ label: one.label, type: one.type, run: runs.get(key(folder, one.label)) ?? null })) }),
    'get-task-run': (folder, label) => runs.get(key(folder, label)) ?? {},
    'start-task': (folder, label) => {
      runs.set(key(folder, label), { state: 'running', output: '' });
      return { state: 'running' };
    },
    'stop-task': (folder, label) => {
      runs.set(key(folder, label), { state: 'stopped', output: '' });
      return { ok: true };
    },
  });
  return { ...createManageApp(world), runs, key, sent: (channel) => world.asked.filter(([name]) => name === channel) };
}

test('read_tasks lists the tasks of the project of the caller, never their commands', async () => {
  const { use, runs, key } = appWith();
  runs.set(key(APP, 'dev'), { state: 'running' });
  assert.deepEqual(await use('read_tasks', {}), {
    project: 'App',
    tasks: [
      { folder: APP, label: 'dev', type: 'shell', state: 'running' },
      { folder: APP, label: 'test', type: 'shell', state: 'not started' },
      { folder: API, label: 'serve', type: 'shell', state: 'not started' },
    ],
  });
});

test('a tasks.json that cannot be read is told', async () => {
  const { use, refused, world } = appWith();
  world.handlers['list-project-tasks'] = () => ({ error: 'tasks.json: unexpected end' });
  assert.deepEqual((await use('read_tasks', {})).problems, [
    { folder: APP, problem: 'tasks.json: unexpected end' },
    { folder: API, problem: 'tasks.json: unexpected end' },
  ]);
  assert.equal(await refused('read_tasks', { folder: APP, label: 'dev' }), 'tasks.json: unexpected end');
  assert.equal(await refused('read_tasks', { label: 'dev' }), 'There is no task "dev" there. read_tasks without "label" lists them.');
});

test('which tasks a session may see', async () => {
  const { use, refused, world } = appWith();
  const NOT_YOURS = 'Sessions can change their own project only. The user decides what sessions can read in Settings › CLIs & sessions.';
  assert.equal(await refused('read_tasks', { project: 'Shop' }), NOT_YOURS);
  assert.equal(await refused('read_tasks', { folder: SHOP }), NOT_YOURS);
  assert.equal(await refused('read_tasks', { project: 'none' }), 'No project named "none".');
  assert.equal(await refused('read_tasks', { folder: '/tmp/none' }), 'Tasks can only be used in the root or an attached folder of a project.');
  assert.equal((await use('read_tasks', { folder: API, project: 'app' })).tasks.length, 1);
  world.settings.agentSessionsRead = 'all';
  assert.equal(await refused('read_tasks', { folder: API, project: 'shop' }), `The folder ${API} is not in that project.`);
  assert.equal((await use('read_tasks', { project: 'shop' })).tasks[0].label, 'shop');
  world.rows.get('lead').projectId = null;
  for (const session of [world.cached.get('lead'), world.live.get('lead')]) session.projectPath = '/tmp/x';
  assert.equal(await refused('read_tasks', {}), 'This session is not in a project: name one with "project".');
});

test('a label in two folders asks for the folder', async () => {
  const { refused, world } = appWith();
  world.taskFiles[API].push(task('dev', { cwd: API }));
  assert.equal(await refused('run_task', { label: 'dev' }), `Several folders have a task "dev": name one with "folder": ${APP}, ${API}`);
});

test('the log is the end of it, as a terminal shows it', async () => {
  const { use, runs, key, refused } = appWith();
  assert.deepEqual(await use('read_tasks', { label: 'dev' }), { project: 'App', folder: APP, label: 'dev', state: 'not started', output: '' });
  runs.set(key(APP, 'dev'), { state: 'exited', exitCode: 1, output: 'one\r\n\x1b[31mtwo\x1b[0m\nten%\rdone\r\n\x1b]0;title\x07three\n\n' });
  assert.deepEqual(await use('read_tasks', { label: 'dev', lines: 3 }), { project: 'App', folder: APP, label: 'dev', state: 'exited', exitCode: 1, output: 'two\ndone\nthree' });
  runs.set(key(APP, 'dev'), { state: 'exited', output: 'x'.repeat(40_000) });
  assert.equal((await use('read_tasks', { label: 'dev' })).output.length, 30_000);
  runs.set(key(APP, 'dev'), { state: 'running' });
  assert.equal((await use('read_tasks', { label: 'dev', untilText: 'ready' })).found, false);
  assert.equal(await refused('read_tasks', { untilText: 'ready' }), '"waitSeconds" and "untilText" need "label".');
  assert.equal(await refused('read_tasks', { waitSeconds: 1 }), '"waitSeconds" and "untilText" need "label".');
});

/** read_tasks alone, over a log that changes at each look. */
function waiting(logs) {
  const asked = [];
  const read = createReadTasks({
    app: {
      ask: async () => {
        asked.push(1);
        return logs[Math.min(asked.length, logs.length) - 1];
      },
    },
    taskFolders: { folderOf: async () => ({ project: { id: 'app', name: 'App' }, folder: APP }) },
    refuse: (message) => {
      throw new Error(message);
    },
    pollMs: 5,
  });
  return { asked, run: (more, signal) => read({ id: 'lead' }, { label: 'dev', lines: 50, waitSeconds: 5, ...more }, signal) };
}

test('a wait ends with the text, with the task, or with the call', async () => {
  const running = (output) => ({ state: 'running', output });
  const text = waiting([running(''), running('starting'), running('ready')]);
  assert.deepEqual([(await text.run({ untilText: 'ready' })).found, text.asked.length], [true, 3]);
  const end = waiting([running(''), { state: 'exited', exitCode: 0, output: 'bye' }]);
  assert.equal((await end.run({})).state, 'exited');
  const cancelled = waiting([running('')]);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 12);
  assert.equal((await cancelled.run({ waitSeconds: 500 }, controller.signal)).state, 'running');
  const late = waiting([running('')]);
  assert.equal((await late.run({ waitSeconds: 0.02 })).state, 'running');
  assert.ok(late.asked.length > 1);
});

test('start shows the very command, runs it after a yes, and is logged as confirmed', async () => {
  const { use, world, sent } = appWith();
  world.taskFiles[APP] = [task('dev', { type: 'compound', executable: undefined, dependsOn: ['db', 'web'], dependsOrder: 'sequence' }), task('db'), task('web', { type: 'compound', executable: undefined, dependsOn: ['api'] }), task('api', { args: ['run', 'api', 'a b'], env: { PORT: '1', OLD: null } })];
  world.reply = () => true;
  const done = await use('run_task', { label: 'dev' });
  assert.deepEqual({ ...done, changeId: 0 }, { folder: APP, label: 'dev', state: 'running', changeId: 0 });
  assert.deepEqual(sent('start-task'), [['start-task', APP, 'dev']]);
  const [question] = world.questions;
  assert.equal(question.title, 'Start the task "dev"');
  assert.equal(question.from, '"Title of lead"');
  assert.deepEqual(
    question.details.map((row) => [row.label, row.value]),
    [
      ['Project', '"App"'],
      ['Folder', APP],
      ['"db" runs the command', 'npm run db'],
      ['"db" runs in', APP],
      ['"api" runs the command', 'npm run api "a b"'],
      ['"api" runs in', APP],
      ['"api" sets the variables', 'PORT=1\nOLD is removed'],
      ['"web" runs first', '"api"'],
      ['"dev" runs first (one after the other)', '"db", "web"'],
    ],
  );
  const row = world.changes.get(done.changeId);
  assert.deepEqual([row.tool, row.op, row.targetType, row.targetId, row.confirmed], ['run_task', 'start_task', 'task', 'dev', true]);
  assert.deepEqual(await use('run_task', { label: 'dev' }), { folder: APP, label: 'dev', state: 'running', note: 'It runs already.' });
});

test('the question names the variables of an env file and never their values, and a change of them is seen', async () => {
  const { use, refused, world } = appWith();
  const secret = (value) => [task('dev', { env: { TOKEN: value, PORT: '1' }, envFile: { path: `${APP}/.env`, names: ['TOKEN'] } })];
  world.taskFiles[APP] = secret('s3cret');
  world.reply = () => true;
  await use('run_task', { label: 'dev' });
  const rows = world.questions[0].details.map((row) => [row.label, row.value]).slice(-2);
  assert.deepEqual(rows, [
    ['"dev" sets the variables', 'PORT=1'],
    ['"dev" sets from its env file, values not shown', `TOKEN\n${APP}/.env`],
  ]);
  assert.ok(!JSON.stringify(world.questions).includes('s3cret'));
  world.reply = () => {
    world.taskFiles[APP] = secret('another');
    return true;
  };
  assert.match(await refused('run_task', { label: 'dev', op: 'restart' }), /^The task changed after the user was asked/);
});

test('a task that only runs others shows them, together', async () => {
  const { use, world } = appWith();
  world.taskFiles[APP] = [task('all', { type: 'compound', executable: undefined, dependsOn: ['a', 'b'] }), task('a', { args: undefined }), task('b')];
  world.reply = () => true;
  await use('run_task', { label: 'all' });
  assert.ok(world.questions[0].details.some((row) => row.label === '"all" runs first (together)'));
});

test('a task with a command does not run what it depends on, so the question does not say it does', async () => {
  const { use, world } = appWith();
  world.taskFiles[APP] = [task('dev', { dependsOn: ['db'] }), task('db')];
  world.reply = () => true;
  await use('run_task', { label: 'dev' });
  assert.deepEqual(
    world.questions[0].details.map((row) => row.label),
    ['Project', 'Folder', '"dev" runs the command', '"dev" runs in'],
  );
});

test('a task started while the user was asked to start it is left as it is', async () => {
  const { use, world, runs, key, sent } = appWith();
  world.reply = () => {
    runs.set(key(APP, 'dev'), { state: 'running' });
    return true;
  };
  assert.deepEqual(await use('run_task', { label: 'dev' }), { folder: APP, label: 'dev', state: 'running', note: 'It runs already.' });
  assert.deepEqual([sent('stop-task').length, sent('start-task').length], [0, 0]);
});

test('without a yes nothing runs', async () => {
  const { refused, world, sent } = appWith();
  world.reply = () => false;
  assert.equal(await refused('run_task', { label: 'dev' }), 'The user said no, so nothing was done.');
  assert.deepEqual(sent('start-task'), []);
});

test('a command that changed while the user was asked does not run, nor one that cannot', async () => {
  const { refused, world, sent } = appWith();
  world.reply = () => {
    world.taskFiles[APP] = [task('dev', { args: ['run', 'other'] })];
    return true;
  };
  assert.match(await refused('run_task', { label: 'dev' }), /^The task changed after the user was asked/);
  world.taskFiles[APP] = [task('dev', { supported: false, error: 'Unsupported task type.' })];
  assert.equal(await refused('run_task', { label: 'dev' }), 'Unsupported task type.');
  assert.deepEqual(sent('start-task'), []);
});

test('a start that fails says why', async () => {
  const { use, world } = appWith();
  world.handlers['start-task'] = () => ({ state: 'failed', error: 'no such program' });
  world.reply = () => true;
  assert.equal((await use('run_task', { label: 'dev' })).error, 'no such program');
});

test('stop needs no yes', async () => {
  const { use, refused, world } = appWith();
  const done = await use('run_task', { label: 'dev', op: 'stop' });
  assert.equal(done.state, 'stopped');
  assert.deepEqual(world.questions, []);
  assert.equal(world.changes.get(done.changeId).confirmed, false);
  world.handlers['stop-task'] = () => ({ ok: false, error: 'It does not run.' });
  assert.equal(await refused('run_task', { label: 'dev', op: 'stop' }), 'It does not run.');
});

test('restart stops the running task, then starts it', async () => {
  const { use, world, runs, key, sent } = appWith();
  runs.set(key(APP, 'dev'), { state: 'running' });
  world.reply = () => true;
  await use('run_task', { label: 'dev', op: 'restart' });
  assert.equal(world.questions[0].title, 'Restart the task "dev"');
  assert.deepEqual([sent('stop-task').length, sent('start-task').length, sent('kill').length], [1, 1, 0]);
});

/** run_task alone, over a task that may not stop, with no real waits. */
function stubborn({ pid, endsOnKill }) {
  const calls = [];
  let state = 'running';
  const run = createRunTask({
    app: {
      tasksIn: () => [task('dev')],
      ask: async (channel) => {
        calls.push(channel);
        return channel === 'get-task-run' ? { state } : { state: 'running' };
      },
      runningTasks: () => [{ projectPath: APP, label: 'dev', pid }],
      killTask: (killed) => {
        calls.push(`kill ${killed}`);
        if (endsOnKill) state = 'exited';
      },
    },
    taskFolders: { folderOf: async () => ({ project: { id: 'app', name: 'App' }, folder: APP }) },
    askUser: async () => {},
    record: () => 1,
    refuse: (message) => {
      throw new Error(message);
    },
    stopMs: 2,
    pollMs: 1,
  });
  return { calls, run: () => run({ id: 'lead' }, { op: 'restart', label: 'dev' }) };
}

test('a restart ends the processes of a task that does not stop, or gives up', async () => {
  const ended = stubborn({ pid: 42, endsOnKill: true });
  await ended.run();
  assert.ok(ended.calls.includes('kill 42'));
  assert.equal(ended.calls.at(-1), 'start-task');
  const stuck = stubborn({ endsOnKill: false });
  await assert.rejects(stuck.run(), /The task did not stop/);
  assert.ok(!stuck.calls.includes('start-task'));
});
