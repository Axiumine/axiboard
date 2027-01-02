// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the side bar, the commands of the palette, the view a target opens on, and a call that says it failed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Folder, Session } from '@axiboard/shared/session-rows';
import { act } from '../../src/ui/act';
import { completeTarget, startTarget } from '../../src/ui/complete-target';
import type { ViewDefinition } from '../../src/ui/contract';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { choicesFor, commandsOf } from '../../src/ui/palette-model';
import { PLAIN_VIEW, type SidebarView } from '../../src/ui/sidebar-marks';
import { listedProjects, rowOfTarget, sessionsOf, sidebarRows } from '../../src/ui/sidebar-model';
import { viewFor } from '../../src/ui/use-places';
import { createFakeLink } from '../support/fake-link';

const session = (sessionId: string, more: Partial<Session> = {}): Session => ({ sessionId, projectPath: '/work/p', name: sessionId, ...more });
const project = (id: string, more: Partial<Project> = {}): Project => ({ id, name: id, root: `/work/${id}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [], ...more });
const data = (projects: Project[], sessions: Session[], more: Partial<LiveSessions> = {}): LiveSessions => {
  const folders: Folder[] = [{ folder: 'one', projectPath: '/work/p', sessions }];
  return { projects, folders, live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined, ...more };
};

test('the side bar lists the active projects, the starred first, and each session once', () => {
  const projects = [project('plain'), project('over', { status: 'done' }), project('star', { starred: true })];
  assert.deepEqual(
    listedProjects(projects).map((one) => one.id),
    ['star', 'plain'],
  );
  const twice: LiveSessions = {
    ...data([], []),
    folders: [
      { folder: 'a', projectPath: '/a', sessions: [session('s')] },
      { folder: 'b', projectPath: '/b', sessions: [session('s')] },
    ],
  };
  assert.equal(sessionsOf(twice).length, 1);
});

const ago = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();
const keysOf = (rows: readonly { key: string }[]): string[] => rows.map((row) => row.key);

test('what runs or is unread shows, then the last used, and the old ones wait behind "+ N older"', () => {
  const used = Array.from({ length: 5 }, (_, at) => session(`r${at}`, { projectId: 'p', modified: new Date(Date.now() - (at + 1) * 1000).toISOString() }));
  const byState: SidebarView = { ...PLAIN_VIEW, group: 'state' };
  const working = session('work', { projectId: 'p', modified: ago(40) });
  const old = session('old', { projectId: 'p', modified: ago(40) });
  const live = { work: { busy: true, attention: false, exited: false, starting: false } };
  const keys = keysOf(sidebarRows(data([project('p')], [...used, working, old], { live }), new Set(), [], byState));
  assert.deepEqual(keys, ['app', 'project:p', 'head:project:p:running', 'session:work', 'head:project:p:idle', 'session:r0', 'session:r1', 'session:r2', 'session:r3', 'session:r4', 'older:project:p']);
});

test('a session under the cursor stays listed though it is old', () => {
  const recent = session('new', { projectId: 'p', modified: ago(0) });
  const mine = session('mine', { projectId: 'p', modified: ago(40) });
  const keys = (kept?: ReadonlySet<string>): string[] => keysOf(sidebarRows(data([project('p')], [recent, mine]), kept));
  assert.ok(!keys().includes('session:mine') && keys().includes('older:project:p'));
  assert.ok(keys(new Set(['session:mine'])).includes('session:mine'));
});

test('the rows: Axiboard, the questions, the projects with their sessions, then the others by folder', () => {
  const rows = sidebarRows(
    data([project('p')], [session('in', { projectId: 'p', runtime: 'codex' }), session('lost', { projectId: 'gone', projectPath: '/work/out' }), session('free', { projectPath: '/work/out' })], { confirmations: [{ id: 'c', sessionId: 'in', from: 'x', tool: 't', title: 'q', details: [], askedAt: 0, expiresAt: 0 }] }),
  );
  assert.deepEqual(keysOf(rows), ['app', 'confirmations', 'project:p', 'head:project:p:today', 'session:in', 'others', 'folder:/work/out', 'session:lost', 'session:free']);
  assert.equal(rows[2]?.detail, undefined);
  assert.deepEqual(rows[7]?.target, { sessionId: 'lost', folder: '/work/out' });
  assert.deepEqual(keysOf(sidebarRows(data([], []))), ['app']);
  assert.deepEqual([rowOfTarget({ sessionId: 's', projectId: 'p' }), rowOfTarget({ projectId: 'p' }), rowOfTarget({})], ['session:s', 'project:p', 'app']);
});

const Nothing = (): null => null;
const view = (id: string, scope: ViewDefinition['scope']): ViewDefinition => ({ id, title: `The ${id}`, scope, component: Nothing });
const VIEWS = [view('s.one', 'session'), view('s.two', 'session'), view('p.one', 'project'), view('a.one', 'app')];

test('a target opens on the view used last for its kind, else on the first of its own', () => {
  assert.equal(viewFor(VIEWS, { sessionId: 's', projectId: 'p' }, 's.two'), 's.two');
  assert.equal(viewFor(VIEWS, { sessionId: 's', projectId: 'p' }, 'gone'), 's.one');
  assert.equal(viewFor(VIEWS, { sessionId: 's', projectId: 'p' }, undefined), 's.one');
  assert.equal(viewFor(VIEWS, { projectId: 'p' }, undefined), 'p.one');
  assert.equal(viewFor([view('p.one', 'project')], { sessionId: 's', projectId: 'p' }, undefined), 'p.one');
  assert.equal(viewFor([], {}, undefined), '');
});

test('a target that names a project or a session alone is completed with its folder and its project', () => {
  const known = data([project('p')], [session('in', { projectId: 'p', projectPath: '/work/p/sub' }), session('free', { projectPath: '/work/out' }), session('held')]);
  assert.deepEqual(completeTarget({ projectId: 'p' }, known), { projectId: 'p', folder: '/work/p' });
  assert.deepEqual(completeTarget({ sessionId: 'in' }, known), { sessionId: 'in', projectId: 'p', folder: '/work/p/sub' });
  assert.deepEqual(completeTarget({ sessionId: 'free' }, known), { sessionId: 'free', folder: '/work/out' });
  // One of the project's folder is of the project, as the engine files it.
  assert.deepEqual(completeTarget({ sessionId: 'held' }, known), { sessionId: 'held', projectId: 'p', folder: '/work/p' });
  assert.deepEqual(completeTarget({ sessionId: 'not-read-yet', projectId: 'p' }, known), { sessionId: 'not-read-yet', projectId: 'p' });
  assert.deepEqual(completeTarget({ projectId: 'p', folder: '/other', focusOn: { a: 'b' } }, known), { projectId: 'p', folder: '/other', focusOn: { a: 'b' } });
  assert.deepEqual(completeTarget({}, known), {});
  // What is made new takes the project; with none, the folder of a session; with neither, nothing.
  assert.deepEqual(startTarget({ projectId: 'p', folder: '/work/p', sessionId: 'in' }), { projectId: 'p' });
  assert.deepEqual(startTarget({ folder: '/work/out', sessionId: 'free' }), { folder: '/work/out' });
  assert.deepEqual(startTarget({}), {});
});

test('the palette offers what fits where it is, and finds by name', () => {
  const opened: unknown[] = [];
  const commands = commandsOf({
    views: VIEWS,
    target: { sessionId: 's', focusOn: { a: 'b' } },
    data: data([project('p')], [session('free', { projectPath: '/work/out' }), session('in', { projectId: 'p' })]),
    open: (viewId, target) => opened.push([viewId, target]),
    actions: [{ id: 'shell:x', label: 'Act', group: 'Shell', run: () => opened.push('act') }],
  });
  assert.deepEqual(
    commands.map((command) => command.id),
    ['view:s.one', 'view:s.two', 'view:a.one', 'shell:x', 'project:p', 'session:free', 'session:in'],
  );
  for (const command of commands) command.run();
  assert.deepEqual(opened, [['s.one', { sessionId: 's' }], ['s.two', { sessionId: 's' }], ['a.one', {}], 'act', [undefined, { projectId: 'p', folder: '/work/p' }], [undefined, { sessionId: 'free', folder: '/work/out' }], [undefined, { sessionId: 'in', folder: '/work/p', projectId: 'p' }]]);
  assert.equal(commands.at(-1)?.group, 'Go to session · p');
  assert.equal(commands.at(-2)?.group, 'Go to session · no project');
  assert.equal(choicesFor(commands, ['shell:x'], '')[0]?.id, 'shell:x');
  const changes = [
    { id: 'review', label: 'Changes to review', group: 'Axiboard', run: () => undefined },
    { id: 'git', label: 'Changes', group: 'Project', run: () => undefined },
  ];
  assert.deepEqual(
    choicesFor(changes, [], 'changes').map((choice) => choice.id),
    ['git', 'review'],
  );
  assert.deepEqual(choicesFor(commands, [], 'the a.one'), [{ id: 'view:a.one', title: 'The a.one', detail: 'Axiboard' }]);
});

test('a call that answers that it failed is an error', async () => {
  const link = createFakeLink({ 'stop-session': { ok: false }, 'launch-session': { error: 'no CLI' }, 'get-projects': [], 'detach-terminal': true });
  await assert.rejects(act(link, 'stop-session', 's'), /That did not work/);
  await assert.rejects(act(link, 'launch-session', { mode: 'new', projectPath: '/work/demo' }), /no CLI/);
  assert.deepEqual(await act(link, 'get-projects'), []);
  assert.equal(await act(link, 'detach-terminal', 's'), true);
});
