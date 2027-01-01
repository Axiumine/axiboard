// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan and Todos tabs: the sessions of an entry, undo, the factory's mark, a plan still in files, the old files
// written again, the backup folder and a phase asked for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Phase, ProjectPlan } from '@axiboard/shared/remote/dto';
import { createElement, useState, type ReactNode } from 'react';
import type { ViewTarget } from '../../src/ui/contract';
import { VIEWS } from '../../src/views/plan/index';
import { factOf, itemKeyOf } from '../../src/views/plan/factory';
import { linkedSessions } from '../../src/views/plan/links';
import { PlanFront } from '../../src/views/plan/notes';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { viewIn } from './support/pick';
import { answer, notice, titleOfDialog } from './screen';

const phase = (id: string, title: string, extra: Partial<Phase> = {}): Phase => ({
  id,
  title,
  line: Number(id.slice(1)),
  headingDone: null,
  ticked: 0,
  done: false,
  items: [
    { id: `${id}a`, line: 10, text: `${title} first`, done: false },
    { id: `${id}b`, line: 11, text: `${title} second`, done: true },
  ],
  ...extra,
});

const at = '2026-12-01T10:00:00Z';
const linkOf = (itemText: string, sessionId: string, kind = 'started', file = 'plan') => ({ file, itemText, sessionId, kind, at });

const data: ProjectPlan = {
  plan: { phases: [phase('p1', 'Set up'), phase('p2', 'Build')], done: 0, total: 2, next: phase('p1', 'Set up') },
  todos: [{ id: 't1', line: 1, text: 'Write docs', done: false }],
  planPath: '/w/plan.md',
  trackerPath: '/w/plan-tracker.md',
  todosPath: '/w/todos.md',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
  links: [linkOf('Set up', 's1', 'ticked'), linkOf('Set up', 's1'), linkOf('Set up', 's2', 'ticked'), linkOf('Set up', 'gone'), linkOf('Set up first', 's1'), linkOf('Write docs', 's1', 'started', 'todos')],
};

const FOLDERS = [
  {
    folder: 'w',
    projectPath: '/w',
    sessions: [
      { sessionId: 's1', name: 'One', modified: at },
      { sessionId: 's2', name: 'Two', modified: at },
    ],
  },
];

interface Open {
  readonly view?: string;
  readonly target?: ViewTarget;
  readonly answers?: Answers;
  readonly options?: FakeLinkOptions;
}

const shown = new Set<Rendered>();

/** The view with the front of the plan beside it, which hears of old files written again. */
async function open({ view = 'plan.plan', target = { projectId: 'w' }, answers = {}, options = {} }: Open = {}): Promise<{ screen: Rendered; link: FakeLink }> {
  const link = createFakeLink({ 'get-project-plan': data, 'apply-plan-ops': { ok: true }, 'get-projects': FOLDERS, 'get-active-sessions': [], ...answers }, options);
  const View = viewIn(VIEWS, view).component;
  const screen = await renderInShell(
    <box flexDirection="column" flexGrow={1}>
      <PlanFront />
      {createElement(View, { target, focused: true })}
    </box>,
    createHosts(link, view, target),
    { width: 120, height: 30 },
  );
  shown.add(screen);
  return { screen, link };
}

const closeAll = async (): Promise<void> => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
};

test('the sessions of an entry: the known ones, the latest first, each once', () => {
  const known = new Map(FOLDERS.flatMap((folder) => folder.sessions).map((session) => [session.sessionId, { ...session, projectPath: '/w' }]));
  assert.deepEqual(
    linkedSessions(data.links, 'plan', 'Set up', known).map((one) => [one.session.sessionId, one.kind]),
    [
      ['s2', 'ticked'],
      ['s1', 'started'],
    ],
  );
  assert.deepEqual(linkedSessions(undefined, 'plan', 'Set up', known), []);
});

test('a row says how many sessions worked on it, and o opens one or lists them', async () => {
  const { screen, link } = await open();
  const frame = await screen.frame();
  assert.match(frame, /0\/2 · 2 sessions/);
  assert.match(frame, /1 session/);
  await screen.press('o');
  assert.equal(titleOfDialog(screen), 'Sessions that worked on this');
  await answer(screen, null);
  await screen.press('o');
  await answer(screen, 's2');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's2' } });
  link.answer('get-active-sessions', ['s1']);
  await screen.press('down', 'o');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  link.answer('get-active-sessions', null);
  await screen.press('o');
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.press('down', 'down');
  assert.ok(!screen.hints().some((hint) => hint.label === 'sessions'));
  await closeAll();
});

test('a deleted entry can be undone, or the line dismissed', async () => {
  const { screen, link } = await open({ view: 'plan.todos' });
  await screen.press('x', 'y');
  assert.match(await screen.frame(), /Deleted "Write docs"\. u undoes it\./);
  await screen.press('u');
  assert.deepEqual(link.callsOf('apply-plan-ops').at(-1), ['w', [{ op: 'restore', id: 't1' }]]);
  assert.ok(!(await screen.frame()).includes('Deleted'));
  await screen.press('x', 'y', 'escape');
  assert.ok(!(await screen.frame()).includes('Deleted'));
  link.answer('apply-plan-ops', { error: 'no' });
  await screen.press('x', 'y');
  assert.ok(!(await screen.frame()).includes('Deleted'));
  await closeAll();
});

const FACTORY = {
  enabled: true,
  marks: ['plan:p1a'],
  jobs: [
    { id: 'j', itemKey: 'plan:p2', stage: 'building' },
    { id: 'k', itemKey: 'todo:t1', stage: 'queued' },
  ],
};

test('the factory marks a row and builds it, after a yes', async () => {
  const withOld = { ...data, plan: { ...data.plan, phases: [...data.plan.phases, phase('p3', 'Old', { archivedAt: at })] } };
  const { screen, link } = await open({ answers: { 'get-project-plan': withOld, 'get-factory-state': FACTORY, 'factory-action': { ok: true } } });
  const frame = await screen.frame();
  assert.match(frame, /✦ Marked for the factory/);
  assert.match(frame, /Build .*✦/);
  await screen.press('m');
  assert.deepEqual(link.callsOf('factory-action').at(-1), ['w', { op: 'mark', key: 'plan:p1', on: true }]);
  await screen.press('down', 'm');
  assert.deepEqual(link.callsOf('factory-action').at(-1), ['w', { op: 'mark', key: 'plan:p1a', on: false }]);
  await screen.press('b');
  assert.equal(titleOfDialog(screen), 'Build with the factory');
  await answer(screen, false);
  await screen.press('b');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('factory-action').at(-1), ['w', { op: 'enqueue', keys: ['plan:p1a'] }]);
  // Nothing to mark on a done item, nor on what a job works on.
  // A done item, a phase a job works on, an archived phase.
  for (let row = 0; row < 3; row += 1) {
    await screen.press('down');
    assert.ok(!screen.hints().some((hint) => hint.label === 'build with the factory'));
  }
  await closeAll();
  const empty = await open({ view: 'plan.todos', answers: { 'get-project-plan': { ...data, todos: [] }, 'get-factory-state': FACTORY } });
  assert.ok(!empty.screen.hints().some((hint) => hint.label === 'mark'));
  await closeAll();
});

test('a factory that is off, a plan still in files and a failed read leave no mark', async () => {
  const off = await open({ view: 'plan.todos', answers: { 'get-factory-state': { enabled: false, jobs: [] } } });
  assert.ok(!off.screen.hints().some((hint) => hint.label === 'mark'));
  await closeAll();
  // A factory that is on and has marked nothing.
  const unmarked = await open({ view: 'plan.todos', answers: { 'get-factory-state': { enabled: true, jobs: [] } } });
  assert.ok(unmarked.screen.hints().some((hint) => hint.label === 'mark'));
  assert.ok(!(await unmarked.screen.frame()).includes('✦'));
  await closeAll();
  const none = await open({ options: { missing: ['get-factory-state'] } });
  assert.ok(!none.screen.hints().some((hint) => hint.label === 'mark'));
  await closeAll();
  const row = { kind: 'todo' as const, item: { line: 1, text: 'x', done: false } };
  assert.equal(itemKeyOf(row), null);
  assert.equal(factOf(null, row), '');
});

test('a plan still in its files says why, and retries the move', async () => {
  // Its entries have no id: the factory cannot take them.
  const noId = { title: 'Old', line: 1, headingDone: null, ticked: 0, done: false, items: [] };
  const files: ProjectPlan = { ...data, plan: { ...data.plan, phases: [noId] }, store: 'files', migrationError: 'The folder is read only.' };
  let reply: unknown = { error: 'Still read only.' };
  const { screen, link } = await open({ answers: { 'get-project-plan': files, 'get-factory-state': FACTORY }, options: { computer: { 'retry-plan-migration': () => reply } } });
  assert.match(await screen.frame(), /could not move this plan/);
  await screen.press('shift+r');
  assert.equal(notice(screen), 'Still read only.');
  reply = null;
  await screen.press('shift+r');
  assert.equal(notice(screen), 'The plan could not be moved');
  reply = { ok: true };
  await screen.press('shift+r');
  assert.deepEqual(link.callsOf('retry-plan-migration').at(-1), ['w']);
  link.answer('get-project-plan', { ...data, store: 'files' });
  await screen.press('shift+r');
  await closeAll();
});

test('a session that writes the old files again is named until the line is dismissed', async () => {
  const { screen, link } = await open();
  await screen.run(() => {
    link.emit('project-plan-straggler', 'w', { file: 'todos.md', sessionId: 's1' });
    link.emit('project-plan-straggler', 'w', { file: 'todos.md', sessionId: 's1' });
    link.emit('project-plan-straggler', 'w', {});
    link.emit('project-plan-straggler', 'other', {});
    link.emit('project-plan-straggler', 7, {});
    link.emit('project-plan-changed', 'w');
  });
  const frame = await screen.frame();
  assert.match(frame, /One still writes todos\.md\./);
  assert.match(frame, /A session still writes a plan file\./);
  await screen.press('escape');
  assert.ok(!(await screen.frame()).includes('still writes'));
  await closeAll();
});

test('the backup folder is opened in Files or its path copied, when there is one', async () => {
  const { screen, link } = await open({ answers: { 'list-project-directory': { ok: false, error: 'missing' } } });
  await screen.press('shift+b');
  assert.equal(notice(screen), 'This project has no backup of its plan files.');
  link.answer('list-project-directory', { ok: true, entries: [] });
  await screen.press('shift+b');
  assert.equal(titleOfDialog(screen), 'Open the backup folder');
  await answer(screen, null);
  await screen.press('shift+b');
  await answer(screen, 'copy');
  await screen.press('shift+b');
  await answer(screen, 'open');
  assert.deepEqual(screen.place(), { viewId: 'files.tree', target: { projectId: 'w', folder: '/w', focusOn: { path: '.axiboard-backup' } } });
  await closeAll();
});

test('a phase of the archive that is asked for shows the archive, also when it was hidden', async () => {
  const archived = { ...data, plan: { ...data.plan, phases: [...data.plan.phases, phase('p3', 'Old', { archivedAt: at })] } };
  const link = createFakeLink({ 'get-project-plan': archived, 'get-projects': FOLDERS });
  const View = viewIn(VIEWS, 'plan.plan').component;
  let ask!: (target: ViewTarget) => void;
  function Asked(): ReactNode {
    const [target, setTarget] = useState<ViewTarget>({ projectId: 'w' });
    ask = setTarget;
    return createElement(View, { target, focused: true });
  }
  const screen = await renderInShell(<Asked />, createHosts(link, 'plan.plan', { projectId: 'w' }), { width: 120, height: 30 });
  shown.add(screen);
  await screen.press('v');
  assert.ok(!(await screen.frame()).includes('Old'));
  await screen.run(() => ask({ projectId: 'w', focusOn: { phase: 'p3' } }));
  assert.match(await screen.frame(), /Old first/);
  await closeAll();
});

test('a phase that is asked for is opened and selected, one that is gone is said', async () => {
  const wanted = await open({ target: { projectId: 'w', focusOn: { phase: 'p2' } } });
  assert.match(await wanted.screen.frame(), /Build first/);
  await wanted.screen.press('space');
  assert.deepEqual(wanted.link.callsOf('apply-plan-ops'), [['w', [{ op: 'set_done', id: 'p2', done: true }]]]);
  await closeAll();
  const gone = await open({ target: { projectId: 'w', focusOn: { phase: 'nope' } } });
  assert.equal(notice(gone.screen), 'This phase is no longer in the plan.');
  await closeAll();
  const other = await open({ target: { projectId: 'w', focusOn: { file: 'x' } } });
  assert.equal(notice(other.screen), undefined);
  await closeAll();
});
