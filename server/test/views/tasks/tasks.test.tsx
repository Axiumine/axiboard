// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a project, a worktree or a folder, and the terminal of one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/tasks/index';
import { createTaskFeed, scrollIn } from '../../../src/views/tasks/task-feed';
import { readTasks, runCall, stopCall, taskCommand, taskItems, taskRow } from '../../../src/views/tasks/tasks-data';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { notice, viewOf } from '../screen';
import { fakeDialogs, PROJECT } from '../fixtures';

const list = viewOf(VIEWS, 'tasks.list');
const log = viewOf(VIEWS, 'tasks.log');
const root = PROJECT.root;
const run = { projectPath: root, label: 'build', state: 'running', running: true, startedAt: 1, endedAt: null, exitCode: null, signal: null, error: null, stopRequested: false, output: 'start\n' };
const failed = { ...run, label: 'test', state: 'failed', running: false, startedAt: 2, exitCode: 1 };
const tasks = [
  { label: 'build', type: 'shell', run },
  { label: 'test', detail: 'Unit', run: failed },
  { label: 'lint', type: 'compound' },
  { label: 'odd', supported: false, error: 'Unknown type' },
];
const project = { ...PROJECT, folders: [{ path: '/work/lib', mode: 'in-place' }] };
const inherited = { filePath: '/work/harbor/.vscode/tasks.json', inherited: true, parentPath: root };
const listing = (folder: string): unknown => {
  if (folder === root) return { tasks, error: null, hasTaskFile: true };
  if (folder === '/work/tree') return { tasks: [{ label: 'dev', type: 'shell', taskSource: inherited }], error: null, hasTaskFile: true };
  return { tasks: [], error: null, hasTaskFile: false };
};
const fake = (): FakeLink =>
  createFakeLink(
    { 'get-project-tree': { projects: [project] } },
    {
      computer: {
        'list-project-tasks': listing,
        'start-task': { running: true, error: 'already running' },
        'stop-task': { error: 'not running' },
        'restart-task': null,
        'stop-all-tasks': () => Promise.reject(new Error('lost')),
        'get-task-run': run,
        'task-input': undefined,
        'task-resize': () => Promise.reject(new Error('gone')),
      },
    },
  );

test('each folder stands with its tasks, and says what is missing, running, failed or inherited', async () => {
  const link = fake();
  const rows = taskItems(await readTasks(link, { projectId: 'p1' })).map(taskRow);
  assert.deepEqual(
    rows.map((row) => [row.title, row.detail, row.mark, row.tone]),
    [
      ['work/harbor', '1 running · 1 failed', undefined, 'danger'],
      ['build', 'Running · shell', '▶', 'ok'],
      ['test', 'Failed (1) · Task exited with code 1.', '✗', 'danger'],
      ['lint', 'Compound task', ' ', undefined],
      ['odd', 'Unknown type', ' ', undefined],
      ['work/lib', 'Create a .vscode/tasks.json to get started.', undefined, 'accent'],
    ],
  );
  assert.equal(taskRow({ key: 'k', folder: root, task: { label: 'doc', type: 'shell', detail: 'Docs' } }).detail, 'Docs');
  const tree = taskItems(await readTasks(link, { projectId: 'p1', folder: '/work/tree' })).map(taskRow);
  assert.deepEqual([tree[0]?.title, tree[0]?.detail], ['work/tree', 'Inherited from harbor']);
  // A worktree stands alone, so that "stop all" from it stops nothing of the project's other folders.
  assert.deepEqual(
    tree.map((row) => row.title),
    ['work/tree', 'dev'],
  );
  assert.equal((await readTasks(link, { projectId: 'p1', folder: root })).length, 2);
  assert.deepEqual(
    (await readTasks(link, { folder: '/work/tree' })).map((one) => one.folder),
    ['/work/tree'],
  );
  assert.deepEqual(await readTasks(link, {}), []);
  link.answer('list-project-tasks', { tasks: [], error: null, hasTaskFile: true });
  const [empty] = taskItems(await readTasks(link, { folder: root }));
  assert.ok(empty);
  assert.equal(taskRow(empty).detail, 'No tasks are configured in .vscode/tasks.json.');
  link.answer('list-project-tasks', () => Promise.reject(new Error('refused')));
  const [refused] = taskItems(await readTasks(link, { folder: root }));
  assert.ok(refused);
  assert.deepEqual([taskRow(refused).detail, taskRow(refused).tone], ['refused', 'danger']);
  assert.equal(taskRow({ key: 'k', folder: root, task: { label: 'done', run: { ...run, running: false, state: 'exited' } } }).mark, '■');
});

test('a command names the run on screen, and says why it did not work unless the task runs', async () => {
  const link = fake();
  const dialogs = fakeDialogs();
  const host = { link, dialogs };
  const at = { folder: root, label: 'build' };
  await taskCommand(host, runCall(at, null));
  await taskCommand(host, runCall(at, run));
  await taskCommand(host, runCall(at, failed));
  await taskCommand(host, stopCall(at, run));
  await taskCommand(host, { method: 'stop-all-tasks', folder: root });
  assert.deepEqual(link.callsOf('start-task'), [[root, 'build']]);
  assert.deepEqual(link.callsOf('restart-task'), [
    [root, 'build', 1],
    [root, 'build', null],
  ]);
  assert.deepEqual(link.callsOf('stop-task'), [[root, 'build', 1]]);
  assert.deepEqual(
    dialogs.notices.map((one) => one.text),
    ['not running', 'lost'],
  );
});

test('the list runs, stops and restarts tasks and opens their output', async () => {
  const link = fake();
  const screen = await renderView(list, { projectId: 'p1' }, link, { width: 120 });
  // A folder's own row opens nothing.
  await screen.press('return', 'r', 'x', 'shift+x', 'down', 'r', 'x', 'return');
  assert.deepEqual(screen.place(), { viewId: 'tasks.log', target: { projectId: 'p1', folder: root, focusOn: { label: 'build' } } });
  await screen.press('down', 'r', 'x', 'down', 'return');
  assert.deepEqual(link.callsOf('start-task'), [[root, 'lint']]);
  await screen.press('r', 'down', 'r', 'return', 'shift+r');
  assert.equal(link.callsOf('start-task').length, 2);
  assert.deepEqual(link.callsOf('stop-all-tasks'), [[root]]);
  await screen.run(() => link.emit('task-state-changed', run));
  await screen.destroy();
  const none = await renderView(list, { projectId: 'p1' }, createFakeLink({ 'get-project-tree': { projects: [] } }, { computer: { 'list-project-tasks': listing } }));
  await none.press('r');
  await none.destroy();
});

test('a folder of no project lists its tasks and opens their output', async () => {
  const link = fake();
  link.answer('list-project-tasks', { tasks: [{ label: 'build', run }], error: null, hasTaskFile: true });
  const screen = await renderView(viewOf(VIEWS, 'tasks.folder'), { folder: '/work/free' }, link, { width: 120 });
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'tasks.folder-log', target: { folder: '/work/free', focusOn: { label: 'build' } } });
  await screen.destroy();
});

const opened = (link: FakeLink, label = 'build'): Promise<Rendered> => renderView(log, { projectId: 'p1', folder: root, focusOn: { label } }, link, { width: 120 });

const runCommand = (screen: Rendered, id: string): Promise<void> =>
  screen.run(() =>
    screen.hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === id)
      ?.run(),
  );

const offered = (screen: Rendered): string[] =>
  screen.hosts.stores.commands.offered
    .get()
    .flat()
    .map((one) => one.id)
    .filter((id) => id.startsWith('task-'));

test('while a task runs its terminal takes the keys, and shows what it writes', async () => {
  const link = fake();
  const screen = await opened(link);
  assert.match(await screen.frame(), /Running[\s\S]*Keys go to the task[\s\S]*start/);
  await screen.run(() => {
    link.emit('task-output', root, 'build', 'more lines\n');
    link.emit('task-output', root, 'other', 'not mine\n');
    link.emit('task-output', '/elsewhere', 'build', 'nor this\n');
    link.emit('task-output', root, 'build', 7);
  });
  const frame = await screen.frame();
  assert.match(frame, /more lines/);
  assert.doesNotMatch(frame, /not mine|nor this/);
  await screen.press('r', 'ctrl+c', 'escape');
  const typed = link.callsOf('task-input').map(([, , data]) => data);
  assert.equal(typed.length, 3);
  assert.equal(typed[0], 'r');
  assert.ok(link.callsOf('task-resize').length > 0);
  assert.deepEqual(link.callsOf('restart-task'), []);
  assert.deepEqual(offered(screen), ['task-stop', 'task-restart']);
  await screen.click('[Stop]');
  await runCommand(screen, 'task-stop');
  assert.deepEqual(link.callsOf('stop-task'), [
    [root, 'build', 1],
    [root, 'build', 1],
  ]);
  await screen.click('[Restart]');
  assert.deepEqual(link.callsOf('restart-task'), [[root, 'build', 1]]);
  link.answer('task-input', () => Promise.reject(new Error('closed')));
  await screen.press('a');
  assert.equal(notice(screen), 'closed');
  await screen.destroy();
});

test('a new run is written from its start, and an ended one gives the keys back to the page', async () => {
  const link = fake();
  const screen = await opened(link);
  link.answer('get-task-run', { ...failed, label: 'build', startedAt: 9, error: 'no shell', output: 'again\n' });
  await screen.run(() => {
    link.emit('task-state-changed', { projectPath: root, label: 'other' });
    link.emit('task-state-changed', null);
    link.emit('task-state-changed', { projectPath: root, label: 'build', startedAt: 9 });
  });
  const frame = await screen.frame();
  assert.match(frame, /Failed \(1\) · no shell[\s\S]*again/);
  assert.doesNotMatch(frame, /\bstart\b|\[Stop\]/);
  assert.deepEqual(offered(screen), ['task-restart']);
  await screen.press('up', 'down', 'pageup', 'pagedown', '[', ']', 'home', 'end', 'r');
  assert.deepEqual(link.callsOf('restart-task'), [[root, 'build', null]]);
  await runCommand(screen, 'scroll-top');
  await runCommand(screen, 'task-restart');
  assert.equal(link.callsOf('restart-task').length, 2);
  await screen.press('escape');
  assert.deepEqual(link.callsOf('task-input'), []);
  await screen.destroy();
});

test('"r" does not run again a task that has only just ended', async () => {
  const link = fake();
  // Later than any clock of this test: always "just ended".
  link.answer('get-task-run', { ...failed, label: 'build', endedAt: Date.now() + 3_600_000 });
  const screen = await opened(link);
  await screen.press('r');
  assert.deepEqual(link.callsOf('restart-task'), []);
  // The button and the command are asked for on purpose.
  await screen.click('[Restart]');
  assert.deepEqual(link.callsOf('restart-task'), [[root, 'build', null]]);
  link.answer('get-task-run', { ...failed, label: 'build', endedAt: 1 });
  await screen.run(() => link.emit('task-state-changed', { projectPath: root, label: 'build', startedAt: 2 }));
  await screen.press('r');
  assert.equal(link.callsOf('restart-task').length, 2);
  await screen.destroy();
});

test('a task that never ran, one that cannot be read, one being read and none chosen', async () => {
  const never = await opened(createFakeLink({}, { computer: { 'get-task-run': null, 'task-resize': undefined } }), 'x');
  assert.match(await never.frame(), /has not run since the computer started/);
  await never.destroy();
  const quiet = await opened(createFakeLink({}, { computer: { 'get-task-run': { ...run, running: false, state: 'idle' }, 'task-resize': undefined } }));
  assert.match(await quiet.frame(), /Ready/);
  await quiet.destroy();
  const broken = await opened(createFakeLink({}, { computer: { 'get-task-run': () => Promise.reject(new Error('lost')), 'task-resize': undefined } }), 'x');
  assert.match(await broken.frame(), /Could not load retained task output: lost/);
  await broken.destroy();
  const loading = await opened(createFakeLink({}, { computer: { 'get-task-run': () => new Promise(() => {}), 'task-resize': undefined } }), 'x');
  assert.match(await loading.frame(), /Loading…/);
  await loading.destroy();
  const none = await renderView(log, { projectId: 'p1', folder: root }, createFakeLink());
  assert.match(await none.frame(), /Choose a task in Tasks\./);
  await none.destroy();
});

test('what comes while a run is read is written once, and nothing without a terminal', () => {
  const written: string[] = [];
  const feed = createTaskFeed(() => ({ write: (data) => written.push(data), replay: (data) => written.push(`all:${data}`) }));
  feed.chunk('b\n');
  feed.read({ ...run, output: 'a\nb\n' });
  feed.chunk('c\n');
  feed.started(1);
  feed.read(run);
  feed.started(2);
  feed.chunk('d');
  feed.started(2);
  feed.read({ ...run, startedAt: 2, output: 'e' });
  feed.read({ ...run, startedAt: 3, output: 'f' });
  feed.read(null);
  assert.deepEqual(written, ['all:a\r\nb\r\n', 'c\r\n', 'all:ed', 'all:f', 'all:']);
  const blind = createTaskFeed(() => null);
  blind.read(run);
  blind.chunk('x');
  assert.doesNotThrow(() => scrollIn(null, 'top'));
});
