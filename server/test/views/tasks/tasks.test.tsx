// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a project and the output of one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/tasks/index';
import { readTasks, sendLine, taskCommand, taskItems, taskRow } from '../../../src/views/tasks/tasks-data';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, notice, viewOf } from '../screen';
import { fakeDialogs, PROJECT } from '../fixtures';

const list = viewOf(VIEWS, 'tasks.list');
const log = viewOf(VIEWS, 'tasks.log');
const root = PROJECT.root;
const run = { projectPath: root, label: 'build', state: 'running', running: true, startedAt: 1, endedAt: null, exitCode: null, signal: null, error: null, stopRequested: false, output: 'start\n' };
const failed = { ...run, label: 'test', state: 'failed', running: false, exitCode: 1 };
const tasks = [
  { label: 'build', type: 'shell', run },
  { label: 'test', detail: 'Unit', run: failed },
  { label: 'lint', type: 'compound' },
  { label: 'odd', supported: false, error: 'Unknown type' },
];
const project = { ...PROJECT, folders: [{ path: '/work/lib', mode: 'in-place' }] };
const listing = (folder: string) => (folder === root ? { tasks, error: null, hasTaskFile: true } : { tasks: [], error: null, hasTaskFile: false });
const fake = () =>
  createFakeLink({
    'get-project-tree': { projects: [project] },
    'list-project-tasks': listing,
    'start-task': { running: true, error: 'already running' },
    'stop-task': { error: 'not running' },
    'restart-task': null,
    'stop-all-tasks': () => Promise.reject(new Error('lost')),
    'get-task-run': run,
    'task-input': { ok: false, error: 'closed' },
  });

test('each folder stands with its tasks, and says what is missing', async () => {
  const link = fake();
  const folders = await readTasks(link, 'p1');
  const rows = taskItems(folders).map(taskRow);
  assert.deepEqual(
    rows.map((row) => [row.title, row.detail, row.mark]),
    [
      ['work/harbor', '', undefined],
      ['build', 'running · shell', '▶'],
      ['test', 'exited 1 · Unit', '✗'],
      ['lint', 'Compound task', ' '],
      ['odd', 'Unknown type', ' '],
      ['work/lib', 'Create a .vscode/tasks.json to get started.', undefined],
    ],
  );
  link.answer('list-project-tasks', { tasks: [], error: null, hasTaskFile: true });
  const [first] = taskItems(await readTasks(link, 'p1'));
  assert.ok(first);
  assert.equal(taskRow(first).detail, 'No tasks are configured in .vscode/tasks.json.');
  link.answer('list-project-tasks', () => Promise.reject(new Error('refused')));
  const refused = await readTasks(link, 'p1');
  assert.equal(taskItems(refused).map(taskRow)[0]?.detail, 'refused');
  assert.equal(taskRow({ key: 'k', folder: root, task: { label: 'done', run: { ...run, running: false, state: 'exited' } } }).mark, '■');
});

test('a command says why it did not work, unless the task runs', async () => {
  const link = fake();
  const dialogs = fakeDialogs('yes', null, 'no');
  const host = { link, dialogs };
  await taskCommand(host, 'start-task', { folder: root, label: 'build' });
  await taskCommand(host, 'restart-task', { folder: root, label: 'build' });
  await taskCommand(host, 'stop-task', { folder: root, label: 'build' });
  await taskCommand(host, 'stop-all-tasks', { folder: root });
  assert.deepEqual(
    dialogs.notices.map((one) => one.text),
    ['not running', 'lost'],
  );
  await sendLine(host, { folder: root, label: 'build' });
  await sendLine(host, { folder: root, label: 'build' });
  assert.deepEqual(link.callsOf('task-input'), [[root, 'build', 'yes\r']]);
  assert.equal(dialogs.notices.at(-1)?.text, 'closed');
});

test('the list runs, stops and restarts tasks and opens their output', async () => {
  const link = fake();
  const screen = await renderView(list, { projectId: 'p1' }, link, { width: 120 });
  await screen.press('r', 'x', 'return', 'shift+x', 'down', 'r', 'x', 'return');
  assert.deepEqual(screen.place(), { viewId: 'tasks.log', target: { projectId: 'p1', folder: root, focusOn: { label: 'build' } } });
  await screen.press('down', 'r', 'x', 'down', 'return');
  assert.deepEqual(link.callsOf('start-task'), [[root, 'lint']]);
  await screen.press('r', 'down', 'r', 'return', 'shift+r');
  assert.equal(link.callsOf('start-task').length, 2);
  await screen.run(() => link.emit('task-state-changed', run));
  assert.ok(link.callsOf('restart-task').length >= 2);
  await screen.destroy();
  const none = await renderView(list, { projectId: 'p1' }, createFakeLink({ 'get-project-tree': { projects: [] } }));
  await none.press('r');
  await none.destroy();
});

test('the output follows what the task writes, and the run when it changes', async () => {
  const link = fake();
  const screen = await renderView(log, { projectId: 'p1', folder: root, focusOn: { label: 'build' } }, link, { width: 120 });
  assert.match(await screen.frame(), /start/);
  await screen.run(() => {
    link.emit('task-output', root, 'build', 'more lines\n');
    link.emit('task-output', root, 'other', 'not mine\n');
    link.emit('task-output', '/elsewhere', 'build', 'nor this\n');
    link.emit('task-output', root, 'build', 7);
  });
  const frame = await screen.frame();
  assert.match(frame, /more lines/);
  assert.doesNotMatch(frame, /not mine|nor this/);
  await screen.press('i');
  await answer(screen, 'y');
  assert.equal(notice(screen), 'closed');
  await screen.press('x', 'r');
  link.answer('get-task-run', failed);
  await screen.run(() => {
    link.emit('task-state-changed', { projectPath: root, label: 'other' });
    link.emit('task-state-changed', null);
    link.emit('task-state-changed', { projectPath: root, label: 'build' });
  });
  assert.match(await screen.frame(), /exited 1/);
  await screen.press('escape');
  await screen.destroy();
});

test('a task that never ran, a refused one, and none chosen', async () => {
  const never = await renderView(log, { projectId: 'p1', folder: root, focusOn: { label: 'x' } }, createFakeLink({ 'get-task-run': null }));
  assert.match(await never.frame(), /has not run since the computer started/);
  await never.destroy();
  const refused = await renderView(log, { projectId: 'p1', folder: root, focusOn: { label: 'x' } }, createFakeLink({ 'get-task-run': { error: 'Not a folder of a project' } }));
  assert.match(await refused.frame(), /Not a folder of a project/);
  await refused.destroy();
  const none = await renderView(log, { projectId: 'p1', folder: root }, createFakeLink());
  assert.match(await none.frame(), /Choose a task in Tasks\./);
  await none.destroy();
  const loading = await renderView(log, { projectId: 'p1', folder: root, focusOn: { label: 'x' } }, createFakeLink({ 'get-task-run': () => new Promise(() => {}) }));
  assert.match(await loading.frame(), /Loading…/);
  await loading.destroy();
});
