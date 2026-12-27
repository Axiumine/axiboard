// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/task-config.ts, the branches the other tests leave: options and presentation merged from the file and from a platform, a
// variable of the env that is not set, a task that is not an object, npm tasks that depend on others and run through npm.cmd on
// Windows, a sequence, and two tasks with one label.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const config = require(srcPaths.file('task-config'));

const workspaceFolder = path.resolve('/tmp/example-project');
const load = (value, options = {}) =>
  config.loadTasksFromText(JSON.stringify(value), {
    workspaceFolder,
    platform: 'linux',
    env: { HOME: '/home/tester' },
    userHome: '/home/tester',
    ...options,
  });
const process_ = (label, extra = {}) => ({ label, type: 'process', command: 'node', ...extra });

test('the options of the file and of a task are merged: a task with no env keeps the env of the file', () => {
  const [task] = load({ version: '2.0.0', options: { env: { A: '1' } }, tasks: [process_('t', { options: { cwd: '${workspaceFolder}' } })] });
  assert.deepEqual(task.env, { A: '1' });
});

test('the presentation of the file, of its platform and of a task are merged, in that order', () => {
  const root = { reveal: 'always' };
  const [both] = load({ version: '2.0.0', presentation: root, linux: { presentation: { panel: 'new' } }, tasks: [process_('t', { presentation: { echo: true } })] });
  assert.deepEqual(both.presentation, { reveal: 'always', panel: 'new', echo: true });
  const [only] = load({ version: '2.0.0', presentation: root, tasks: [process_('t')] });
  assert.deepEqual(only.presentation, { reveal: 'always' });
});

test('a variable of the env that is not set is empty, and a task with no platform asked takes the one of this computer', () => {
  const [task] = load({ version: '2.0.0', tasks: [process_('t', { args: ['${env:NOT_SET_ANYWHERE}', '${env:HOME}'] })] });
  assert.deepEqual(task.args, ['', '/home/tester']);
  const alone = config.normalizeTask({ label: 'x', command: 'y' }, {}, { workspaceFolder: '/w' });
  assert.deepEqual([alone.executable, alone.type, alone.presentation], ['y', 'shell', {}]);
});

test('a task that is not an object has no label, and fails the file', () => {
  assert.throws(() => config.normalizeTask(5, {}, { workspaceFolder: '/w', env: {} }, 'linux'), /Every task must have a string label/);
  assert.throws(() => load({ version: '2.0.0', tasks: [5] }), /Every task must have a string label/);
});

test('an npm task that depends on others is still an npm task, and a sequence is a sequence', () => {
  const tasks = load({ version: '2.0.0', tasks: [process_('lint'), { label: 'build', type: 'npm', script: 'build', dependsOn: ['lint'] }, { label: 'ci', dependsOn: ['lint', 'build'], dependsOrder: 'sequence' }] });
  const [, build, ci] = tasks;
  assert.deepEqual([build.type, build.executable, build.args, build.dependsOn], ['npm', 'npm', ['run', 'build'], ['lint']]);
  assert.deepEqual([ci.type, ci.dependsOrder], ['compound', 'sequence']);
});

test('npm is npm.cmd on Windows', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', descriptor));
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  const [build] = load({ version: '2.0.0', tasks: [{ label: 'build', type: 'npm', script: 'build' }] }, { platform: 'win32' });
  assert.equal(build.executable, 'npm.cmd');
});

test('two tasks with the same label are an error that names the file and the label', () => {
  assert.throws(() => load({ version: '2.0.0', tasks: [process_('a'), process_('b'), process_('a')] }, { filePath: 'x/tasks.json' }), /x\/tasks\.json: duplicate task label "a"/);
});
