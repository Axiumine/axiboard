// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager on screen: its three tabs, what each key does and what it asks first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/processes/index';
import type { ViewDefinition, ViewTarget } from '../../../src/ui/contract';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { GB, fails, owner, proc, usage } from './support';

function viewOf(id: string): ViewDefinition {
  const view = VIEWS.find((one) => one.id === id);
  assert.ok(view);
  return view;
}

const tasks = viewOf('processes.processes');
const projectDisk = viewOf('processes.disk');
const SIZE = { width: 130, height: 40 };

const disks = [
  { name: 'root', mount: '/', totalBytes: 100 * GB, freeBytes: 15 * GB, primary: true },
  { name: 'data', mount: '/data', totalBytes: 200 * GB, freeBytes: 100 * GB, primary: false },
];
const folder = { path: '/work/a', name: 'a-folder', bytes: 20 * GB, isRoot: true, inside: null, alsoIn: [] };
const measured = { ok: true, measuring: false, measuredAt: Date.now(), totalBytes: 20 * GB, projects: [{ id: 'p1', name: 'Alpha', status: null, bytes: 20 * GB, ringBytes: 20 * GB, folders: [folder] }] };
const graphs = {
  ok: true,
  measuring: false,
  measuredAt: 1,
  totalBytes: 2000,
  error: null,
  graphs: [
    { name: 'work-old', path: '/work/old', bytes: 1024, state: 'gone', projectId: null, projectName: null, folder: null },
    { name: 'work-a', path: '/work/a', bytes: 2048, state: 'project', projectId: 'p1', projectName: 'Alpha', folder: '/work/a' },
  ],
};

const answers = (patch: Answers = {}): Answers => ({
  'get-process-usage': usage({ disks, owners: [owner({ processes: [proc({ pid: 100, depth: 0 }), proc()] })] }),
  'get-project-tree': { projects: [{ id: 'p1', root: '/work/a', folders: [] }] },
  'get-projects': [{ sessions: [{ sessionId: 's1', projectPath: '/code/acme/app', projectId: 'p1', name: 'Fix the login' }] }],
  'get-project-disk-usage': measured,
  'get-graph-usage': graphs,
  'get-disk-folder-children': { ok: true, entries: [{ path: '/work/a/src', name: 'sources', bytes: GB, isDir: false }], others: { count: 0, bytes: 0 } },
  'stop-owner': { ok: true },
  'force-stop-owner': { ok: true },
  'kill-owned-process': { ok: true },
  'delete-graphs': { ok: true, deleted: [], freedBytes: 0, failed: [], skipped: [] },
  'reindex-graph': { ok: true },
  ...patch,
});

async function shown(patch: Answers = {}, target: ViewTarget = {}, options: FakeLinkOptions = {}, view = tasks): Promise<Rendered> {
  return renderView(view, target, createFakeLink(answers(patch), options), SIZE);
}

const has = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text} is not on screen:\n${frame}`);
};

test('the memory, the sessions by RAM, and stopping one, then forcing it', async () => {
  const screen = await shown();
  await has(screen, 'App and sessions / in use / installed', 'By RAM · Live · every 3s', 'Fix the login', 'Claude · acme/app · PID 100');
  await screen.press('x');
  await has(screen, 'Stop this session?');
  await screen.press('n');
  assert.deepEqual(screen.hosts.link.callsOf('stop-owner'), []);
  await screen.press('x', 'y');
  assert.deepEqual(screen.hosts.link.callsOf('stop-owner'), [[{ kind: 'session', id: 's1' }]]);
  await has(screen, 'stopping…');
  await screen.press('x');
  await has(screen, 'Force kill?');
  await screen.press('y');
  assert.equal(screen.hosts.link.callsOf('force-stop-owner').length, 1);
  await screen.destroy();
});

test('the processes of a session, ending one, and opening the session', async () => {
  const screen = await shown();
  await screen.press('return', 'down', 'down');
  await has(screen, '└ node cli.js', 'PID 101 · node cli.js');
  await screen.press('return', 'x');
  await has(screen, 'End this process?');
  await screen.press('y');
  assert.deepEqual(screen.hosts.link.callsOf('kill-owned-process'), [[{ kind: 'session', id: 's1' }, 101, false]]);
  await screen.press('x', 'y');
  assert.equal(screen.hosts.link.callsOf('kill-owned-process')[1]?.[2], true);
  await screen.press('up', 'up', 'o');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1', projectId: 'p1', folder: '/code/acme/app' } });
  await screen.destroy();
});

test('a session no list knows opens by its id alone, and a failed reading keeps what was read', async () => {
  const screen = await shown({ 'get-projects': [], 'get-process-usage': usage({ owners: [owner({ projectPath: null })] }) });
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  screen.hosts.link.answer('get-process-usage', fails('gone away'));
  await screen.press('r');
  await has(screen, 'Error: gone away', 'Refresh failed', 'Claude session');
  await screen.destroy();
});

test('a task leads to its log, when a project has its folder', async () => {
  const task = owner({ kind: 'task', id: 't', type: 'task', label: 'dev', projectPath: '/work/a' });
  const screen = await shown({ 'get-process-usage': usage({ owners: [task] }) });
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'tasks.log', target: { projectId: 'p1', folder: '/work/a', focusOn: { label: 'dev' } } });
  await screen.destroy();
  const lost = await shown({ 'get-process-usage': usage({ owners: [{ ...task, projectPath: '/elsewhere' }] }) });
  await lost.press('o');
  await has(lost, 'No project has the folder of this task.');
  assert.equal(lost.place().viewId, 'processes.processes');
  await lost.destroy();
});

test('the disk: its parts, what opens in them, and measuring again', async () => {
  const screen = await shown();
  await screen.press('right');
  await has(screen, '85.0 GB / 100 GB', '85% used', 'Low on space', 'data: 100 GB free of 200 GB', 'Projects measured just now', 'Code graphs', 'Alpha');
  await screen.press('down', 'return', 'down', 'return');
  await has(screen, 'a-folder', 'sources');
  await screen.press('m');
  assert.deepEqual(
    screen.hosts.link.callsOf('get-project-disk-usage').filter(([again]) => again),
    [[true]],
  );
  await screen.destroy();
});

test('a computer that says less about its disk', async () => {
  const none = await shown({ 'get-process-usage': usage() }, { focusOn: { tab: 'disk' } });
  await has(none, 'does not say how much of its disk is free');
  await none.destroy();
  const old = await shown({}, { focusOn: { tab: 'disk' } }, { missing: ['get-graph-usage', 'get-project-disk-usage', 'get-disk-folder-children'] });
  await has(old, 'Used', 'Free');
  assert.ok(!(await old.frame()).includes('Code graphs'));
  await old.destroy();
  const failed = await shown({ 'get-project-disk-usage': fails('no du') }, { focusOn: { tab: 'disk' } });
  await has(failed, 'Error: no du');
  await failed.destroy();
});

test('the code graphs: the groups open, and each delete asks first', async () => {
  const screen = await shown({}, { focusOn: { tab: 'graphs' } });
  await has(screen, '3 KB · 2 graphs', 'Free 1 KB…', 'To review', 'Folder gone', 'Alpha');
  await screen.press('down', 'x');
  await has(screen, 'Delete the code graph of “old” and free 1 KB?');
  await screen.press('y');
  assert.deepEqual(screen.hosts.link.callsOf('delete-graphs'), [['gone', ['work-old']]]);
  await screen.press('f', 'y');
  assert.equal(screen.hosts.link.callsOf('delete-graphs').length, 2);
  await screen.press('down', 'down', 'return', 'down', 'r');
  assert.deepEqual(screen.hosts.link.callsOf('reindex-graph'), [['work-a']]);
  await has(screen, '/work/a');
  await screen.destroy();
});

test('no code graphs says why, and an old computer has no tab for them', async () => {
  const empty = await shown({ 'get-graph-usage': { ...graphs, graphs: [] } }, { focusOn: { tab: 'graphs' } });
  await has(empty, 'There are no code graphs on the computer.');
  await empty.destroy();
  const old = await shown({}, {}, { missing: ['get-graph-usage'] });
  assert.ok(!(await old.frame()).includes('Code graphs'));
  await old.destroy();
});

test('the folders of one project', async () => {
  const screen = await shown({}, { projectId: 'p1' }, {}, projectDisk);
  await has(screen, 'Alpha: 20.0 GB', 'Projects measured just now', 'a-folder');
  await screen.press('return');
  await has(screen, 'sources');
  await screen.press('m');
  assert.deepEqual(
    screen.hosts.link.callsOf('get-project-disk-usage').filter(([again]) => again),
    [[true]],
  );
  await screen.destroy();
});

test('a project not measured yet, or not at all', async () => {
  const measuring = await shown({ 'get-project-disk-usage': { ...measured, measuring: true, projects: null } }, { projectId: 'p1' }, {}, projectDisk);
  await has(measuring, 'Measuring the projects (their folder and attached folders)…');
  await measuring.destroy();
  const other = await shown({}, { projectId: 'p2' }, {}, projectDisk);
  await has(other, 'This project has not been measured.');
  await other.destroy();
  const never = await shown({ 'get-project-disk-usage': { ...measured, measuredAt: null } }, { projectId: 'p1' }, {}, projectDisk);
  assert.ok(!(await never.frame()).includes('Projects measured'));
  await never.destroy();
});

test('a disk with room says no warning', async () => {
  const roomy = [{ name: 'root', mount: '/', totalBytes: 100 * GB, freeBytes: 80 * GB, primary: true }];
  const screen = await shown({ 'get-process-usage': usage({ disks: roomy }) }, { focusOn: { tab: 'disk' } });
  await has(screen, '20% used');
  await screen.destroy();
});
