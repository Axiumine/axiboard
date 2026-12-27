// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/task-config.ts where test/task-config.test.js does not go: files that are not tasks.json, a task of a type that is
// not run yet, a task without its command, a parent's env file and program (a worktree runs what its parent has), and the
// path of the file.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require(srcPaths.file('task-config'));

const workspaceFolder = path.resolve('/tmp/example-project');
const load = (value, options = {}) =>
  config.loadTasksFromText(typeof value === 'string' ? value : JSON.stringify(value), {
    workspaceFolder,
    platform: 'linux',
    env: { HOME: '/home/tester' },
    userHome: '/home/tester',
    ...options,
  });

test('the tasks file is in .vscode', () => {
  assert.equal(config.TASKS_RELATIVE_PATH, path.join('.vscode', 'tasks.json'));
});

test('a file that is not JSONC, not an object, not version 2.0.0 or without a tasks array is refused with the file named', () => {
  assert.throws(() => config.parseJsonc('{ "tasks": [', 'x/tasks.json'), /x\/tasks\.json: .* at offset \d+/);
  assert.throws(() => config.parseJsonc('[1, 2]', 'x/tasks.json'), /x\/tasks\.json: expected a JSON object/);
  assert.throws(() => load({ version: '1.0.0', tasks: [] }, { filePath: 'x/tasks.json' }), /only tasks\.json version 2\.0\.0 is supported/);
  assert.throws(() => load({ version: '2.0.0', tasks: 'many' }, { filePath: 'x/tasks.json' }), /expected a tasks array/);
  assert.deepEqual(load({ tasks: [] }), []);
  assert.equal(config.parseJsonc('{ "a": 1, }').a, 1);
});

test('a task of a type that is not run yet is shown, and cannot be run; a shell task without its command is an error', () => {
  const [typed] = load({ version: '2.0.0', tasks: [{ label: 'Gulp', type: 'gulp', task: 'build' }] });
  assert.deepEqual([typed.supported, typed.error], [false, 'Task type "gulp" is not supported yet']);
  assert.throws(() => load({ version: '2.0.0', tasks: [{ label: 'Empty', type: 'shell', command: '' }] }), /Task "Empty" is missing its command/);
  assert.throws(() => load({ version: '2.0.0', tasks: [{ label: 'Npm', type: 'npm' }] }), /Task "Npm" is missing its npm script/);
  assert.throws(() => load({ version: '2.0.0', tasks: [{ label: 'Args', type: 'shell', command: 'x', args: 'one' }] }), /Task args must be an array/);
});

test('an env file that is not there is read from the parent of a worktree, and when the parent has none either it is the error', () => {
  const parent = path.resolve('/tmp/parent-project');
  const text = { version: '2.0.0', tasks: [{ label: 'Env', type: 'process', command: 'node', options: { envFile: '${workspaceFolder}/.env' } }] };
  const missing = (file) => {
    throw Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' });
  };
  const [task] = load(text, {
    fallbackWorkspaceFolder: parent,
    readFile: (file) => {
      if (file === path.join(parent, '.env')) return 'FROM=parent\n';
      return missing(file);
    },
  });
  assert.deepEqual(task.env, { FROM: 'parent' });
  assert.throws(() => load(text, { fallbackWorkspaceFolder: parent, readFile: missing }), /Could not read task env file .*\.env: ENOENT/);
  assert.throws(() => load(text, { readFile: missing }), /Could not read task env file/);
  assert.throws(
    () =>
      load(text, {
        readFile: () => {
          throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
        },
      }),
    /Could not read task env file .*EACCES/,
  );
  const [relative] = load(
    { ...text, tasks: [{ ...text.tasks[0], options: { envFile: 'rel.env' } }] },
    {
      readFile: (file) => {
        assert.equal(file, path.join(workspaceFolder, 'rel.env'));
        return 'A=1\n';
      },
    },
  );
  assert.deepEqual(relative.env, { A: '1' });
});

test("a program the parent has and a worktree does not is the parent's", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-task-config-cov-'));
  try {
    const parent = path.join(root, 'parent');
    const worktree = path.join(root, 'worktree');
    fs.mkdirSync(path.join(parent, 'bin'), { recursive: true });
    fs.mkdirSync(worktree);
    fs.writeFileSync(path.join(parent, 'bin', 'tool'), '');
    const text = { version: '2.0.0', tasks: [{ label: 'Tool', type: 'process', command: '${workspaceFolder}/bin/tool' }] };
    const [task] = load(text, { workspaceFolder: worktree, fallbackWorkspaceFolder: parent });
    assert.equal(task.executable, path.join(parent, 'bin', 'tool'));
    const [other] = load(text, { workspaceFolder: worktree, fallbackWorkspaceFolder: path.join(root, 'nowhere') });
    assert.equal(other.executable, path.join(worktree, 'bin', 'tool'), "neither has it: the worktree's path stays");
    const [alone] = load(text, { workspaceFolder: worktree });
    assert.equal(alone.executable, path.join(worktree, 'bin', 'tool'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the file of a workspace: where the Claude CLI puts a worktree, and the parent it infers', () => {
  const sep = path.sep;
  const parent = `${sep}src${sep}web`;
  const worktree = `${parent}${sep}.claude${sep}worktrees${sep}feature`;
  assert.equal(config.worktreeParentPath(worktree), parent);
  assert.equal(config.worktreeParentPath(`${worktree}${sep}deeper`), null);
  assert.equal(config.worktreeParentPath(`${parent}${sep}.claude${sep}worktrees${sep}`), null);
  assert.equal(config.worktreeParentPath(parent), null);
  const there = path.join(parent, '.vscode', 'tasks.json');
  assert.deepEqual(
    config.taskFileForWorkspace(worktree, (file) => file === there),
    { filePath: there, inherited: true, parentPath: parent },
  );
  assert.equal(
    config.taskFileForWorkspace(parent, () => false),
    null,
  );
  assert.equal(config.loadProjectTasks(path.join(os.tmpdir(), 'axiboard-no-such-folder-for-tasks')).length, 0);
  assert.equal(config.platformKey('darwin'), 'osx');
  assert.equal(config.platformKey('win32'), 'windows');
  assert.equal(config.platformKey('linux'), 'linux');
});

test('a task that is missing, unsupported or part of a cycle cannot be resolved', () => {
  const tasks = load({
    version: '2.0.0',
    tasks: [
      { label: 'a', dependsOn: ['b'] },
      { label: 'b', dependsOn: ['a'] },
      { label: 'g', type: 'gulp' },
    ],
  });
  assert.throws(() => config.resolveTaskGraph(tasks, 'missing'), /Task "missing" was not found/);
  assert.throws(() => config.resolveTaskGraph(tasks, 'a'), /dependency cycle detected at "a"/);
  assert.throws(() => config.resolveTaskGraph(tasks, 'g'), /Task type "gulp" is not supported yet/);
});

test('values of the env of a task: nested ones are expanded, null removes a variable, and a detail with a variable is not shown for a disabled task', () => {
  const [task] = load({
    version: '2.0.0',
    tasks: [
      {
        label: 'Env',
        type: 'process',
        command: 'node',
        options: { env: { LIST: ['${workspaceFolder}/a', 'b'], MAP: { key: '${userHome}' }, GONE: null, PLAIN: 'x', NUM: 5 } },
      },
    ],
  });
  assert.deepEqual(task.env, { LIST: `${workspaceFolder}/a,b`, MAP: '[object Object]', GONE: null, PLAIN: 'x', NUM: '5' });
  const [disabled] = load({ version: '2.0.0', tasks: [{ label: 'File', detail: 'Runs ${relativeFile}', type: 'shell', command: 'x', args: ['${relativeFile}'] }] });
  assert.equal(disabled.supported, false);
  assert.equal(disabled.detail, '', 'what cannot be expanded is not shown');
});

test('a parent whose env file has a relative path is read there, and the functions of the module are what it exports', () => {
  const parent = path.resolve('/tmp/parent-project');
  const text = { version: '2.0.0', tasks: [{ label: 'Env', type: 'process', command: 'node', options: { envFile: '.env' } }] };
  const [task] = load(text, {
    fallbackWorkspaceFolder: parent,
    readFile: (file) => {
      if (file !== path.join(parent, '.env')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return 'FROM=parent\n';
    },
  });
  assert.deepEqual(task.env, { FROM: 'parent' });
  assert.equal(config.expandString('${workspaceFolder}/x', { workspaceFolder: '/w' }), '/w/x');
  assert.equal(config.expandString(5, { workspaceFolder: '/w' }), 5);
  assert.equal(config.normalizeTask({ label: 'x', command: 'y' }, {}, { workspaceFolder: '/w', env: {} }, 'linux').executable, 'y');
});

test("options and presentation are merged from the file, its platform, the task and the task's platform, the env of each over the one before", () => {
  const [task] = load({
    version: '2.0.0',
    options: { env: { A: 'root', B: 'root' } },
    presentation: { reveal: 'always', panel: 'shared' },
    linux: { options: { env: { B: 'linux', C: 'linux' } }, presentation: { panel: 'new' } },
    tasks: [
      {
        label: 'Merged',
        command: 'x',
        options: { env: { C: 'task', D: 'task' } },
        presentation: { echo: false },
        linux: { options: { env: { D: 'task-linux' } }, presentation: { focus: true } },
      },
    ],
  });
  assert.deepEqual(task.env, { A: 'root', B: 'linux', C: 'task', D: 'task-linux' });
  assert.deepEqual(task.presentation, { reveal: 'always', panel: 'new', echo: false, focus: true });
  const [plain] = load({ version: '2.0.0', presentation: { reveal: 'never' }, tasks: [{ label: 'Plain', command: 'x' }] });
  assert.deepEqual(plain.presentation, { reveal: 'never' }, 'a file with a presentation and no platform part');
  const [odd] = load({ version: '2.0.0', options: { env: 'junk' }, tasks: [{ label: 'Odd', command: 'x', options: { env: ['junk'] } }] });
  assert.deepEqual(odd.env, {}, 'an env that is not a map is dropped');
  const [later] = load({ version: '2.0.0', options: { env: null }, tasks: [{ label: 'Later', command: 'x', options: { env: { A: '1' } } }] });
  assert.deepEqual(later.env, { A: '1' });
});

test('an env variable that is not set is empty, with or without an env given to the expansion', () => {
  assert.equal(config.expandString('<${env:AXI_TASK_CONFIG_UNSET}>', { workspaceFolder: '/w', env: {} }), '<>');
  assert.equal(config.expandString('<${env:AXI_TASK_CONFIG_SET}>', { workspaceFolder: '/w', env: { AXI_TASK_CONFIG_SET: 'v' } }), '<v>');
  assert.equal(config.expandString('<${env:AXI_TASK_CONFIG_UNSET}>', { workspaceFolder: '/w' }), '<>');
});

test('without an env of its own a task reads the one of the process, and without a platform it takes the one it runs on', (t) => {
  process.env.AXI_TASK_CONFIG_FROM = 'process';
  t.after(() => {
    delete process.env.AXI_TASK_CONFIG_FROM;
  });
  const task = config.normalizeTask({ label: 'Env', command: 'echo', args: ['${env:AXI_TASK_CONFIG_FROM}'] }, {}, { workspaceFolder: '/w' });
  assert.deepEqual(task.args, ['process']);
  assert.throws(() => config.normalizeTask(null, {}, { workspaceFolder: '/w', env: {} }), /Every task must have a string label/);
  assert.throws(() => load({ version: '2.0.0', tasks: [5] }), /Every task must have a string label/);
});

test('a task with a sequence of dependencies, one with dependencies and its own npm script, and two with the same label', () => {
  const tasks = load({
    version: '2.0.0',
    tasks: [
      { label: 'seq', dependsOn: 'one', dependsOrder: 'sequence' },
      { label: 'one', type: 'npm', script: 'build', dependsOn: ['seq'] },
    ],
  });
  assert.deepEqual(
    tasks.map((task) => [task.label, task.type, task.dependsOrder, task.dependsOn]),
    [
      ['seq', 'compound', 'sequence', ['one']],
      ['one', 'npm', 'parallel', ['seq']],
    ],
  );
  assert.throws(
    () =>
      load(
        {
          version: '2.0.0',
          tasks: [
            { label: 'twice', command: 'a' },
            { label: 'twice', command: 'b' },
          ],
        },
        { filePath: 'x/tasks.json' },
      ),
    /x\/tasks\.json: duplicate task label "twice"/,
  );
});

test('an npm task runs npm.cmd on Windows and npm elsewhere', (t) => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', real));
  const run = () => load({ version: '2.0.0', tasks: [{ label: 'Build', type: 'npm', script: 'build' }] })[0].executable;
  Object.defineProperty(process, 'platform', { ...real, value: 'win32' });
  assert.equal(run(), 'npm.cmd');
  Object.defineProperty(process, 'platform', { ...real, value: 'linux' });
  assert.equal(run(), 'npm');
});

test('a type that is no text names no type that runs, and a presentation that is no object is none', () => {
  const [number, list] = load({
    tasks: [
      { label: 'n', type: 5, command: 'a' },
      { label: 'l', type: ['shell'], command: 'a' },
    ],
  });
  assert.deepEqual([number.type, number.supported, number.error], ['5', false, 'Task type "5" is not supported yet']);
  assert.deepEqual([list.type, list.supported], ['["shell"]', false]);
  const [unsupported] = load({ tasks: [{ label: 'u', command: '${file}', presentation: 'shared' }] });
  assert.deepEqual([unsupported.supported, unsupported.presentation], [false, {}]);
  const [kept] = load({ tasks: [{ label: 'k', command: '${file}', presentation: { reveal: 'never' } }] });
  assert.deepEqual(kept.presentation, { reveal: 'never' });
});
