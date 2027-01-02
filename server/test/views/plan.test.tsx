// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan and the todos: the rows, the change each key asks, and the views on screen.
import { isList } from '../../../src/common/unknown-values';
import { at, shifted, viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Phase, ProjectPlan } from '@axiboard/shared/remote/dto';
import { VIEWS } from '../../src/views/plan/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { emptyText, hiddenCount, idOf, listRow, moveChange, partTitle, planRows, rowKey, startOf, textOf, doneOf } from '../../src/views/plan/model';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';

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

const phases = [phase('p1', 'Set up'), phase('p2', 'Build', { done: true }), phase('p3', 'Old', { archivedAt: '2026-12-01', done: true }), phase('p4', 'One line', { single: true, items: [] })];

const data: ProjectPlan = {
  plan: { phases, done: 2, total: 4, next: phases[0] ?? null },
  todos: [
    { id: 't1', line: 1, text: 'Write docs', done: false },
    { id: 't2', line: 2, text: 'Ship', done: true },
    { id: 't3', line: 3, text: 'Test', done: false },
  ],
  planPath: 'plan.md',
  trackerPath: 'plan-tracker.md',
  todosPath: 'todos.md',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
};

const none = new Map<string, boolean>();
const rows = (part: 'plan' | 'todos', showDone = false, toggled = none) => planRows(data, part, { toggled, showDone });

test('the next phase is open, the others are folded, and the archive shows on request', () => {
  assert.deepEqual(rows('plan').map(rowKey), ['phase:p1', 'item:p1a', 'item:p1b', 'phase:p2', 'phase:p4']);
  assert.deepEqual(rows('plan', true).map(rowKey).at(-1), 'phase:p3');
  assert.ok(
    rows('plan', false, new Map([['p2', true]]))
      .map(rowKey)
      .includes('item:p2a'),
  );
  assert.ok(
    !rows('plan', false, new Map([['p1', false]]))
      .map(rowKey)
      .includes('item:p1a'),
  );
  assert.deepEqual(rows('todos').map(rowKey), ['todo:t1', 'todo:t3']);
  assert.equal(rows('todos', true).length, 3);
});

test('each row reads with its tick, its count and its place in the tree', () => {
  const [first, item, done, second, single] = rows('plan');
  assert.ok(first && item && done && second && single);
  assert.deepEqual(listRow(first), { title: '▾ Set up', mark: '[ ]', detail: '0/2', tone: 'accent' });
  assert.deepEqual(listRow(item), { title: 'Set up first', mark: '[ ]', indent: 4, tone: 'text' });
  assert.equal(listRow(done).tone, 'muted');
  assert.equal(listRow(second).title, '▸ Build');
  assert.equal(listRow(single).detail, '');
  const archived = at(rows('plan', true), -1);
  assert.equal(listRow(archived).detail, '0/2 · archived');
  assert.equal(listRow(at(rows('todos'), 0)).indent, 0);
});

test('the title and the empty text say what there is', () => {
  assert.equal(partTitle(data, 'plan'), 'Plan · 2 of 4 done');
  assert.equal(partTitle(data, 'todos'), 'Todos · 2 open');
  const empty = { ...data, plan: { phases: [], done: 0, total: 0, next: null }, todos: [] };
  assert.equal(partTitle(empty, 'plan'), 'Plan');
  assert.equal(partTitle(empty, 'todos'), 'Todos');
  assert.match(emptyText(empty, 'plan'), /No plan yet/);
  assert.match(emptyText(data, 'plan'), /in the archive/);
  assert.equal(emptyText(data, 'todos'), 'Everything is done.');
  assert.match(emptyText(empty, 'todos'), /Nothing open/);
  assert.equal(hiddenCount(data, 'plan'), 1);
  assert.equal(hiddenCount(data, 'todos'), 1);
});

test('a row moves among its own: items in their phase, phases with phases, todos with todos', () => {
  const [first, item, second] = rows('plan');
  assert.ok(first && item && second);
  assert.equal(moveChange(data, first, -1), null);
  assert.deepEqual(moveChange(data, first, 1), { op: 'move', id: 'p1', after: 'p2' });
  assert.deepEqual(moveChange(data, item, 1), { op: 'move', id: 'p1a', after: 'p1b' });
  assert.deepEqual(moveChange(data, second, -1), { op: 'move', id: 'p1b', after: null });
  assert.equal(moveChange(data, second, 1), null);
  const todos = rows('todos');
  assert.deepEqual(moveChange(data, at(todos, 1), -1), { op: 'move', id: 't3', after: null });
  const archived = at(rows('plan', true), -1);
  assert.equal(moveChange(data, archived, 1), null);
  assert.equal(moveChange(data, { kind: 'todo', item: { line: 9, text: 'x', done: false } }, 1), null);
});

test('a row has a text, an id and the session it starts', () => {
  const [first, item] = rows('plan');
  const todo = at(rows('todos'), 0);
  assert.ok(first && item);
  assert.equal(idOf(first), 'p1');
  assert.equal(textOf(item), 'Set up first');
  assert.equal(doneOf(item), false);
  assert.match(startOf(data, first).prompt, /Work on this phase/);
  assert.match(startOf(data, item).prompt, /Work on this item/);
  assert.deepEqual(startOf(data, todo).file, 'todos');
});

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const link = (answers: Record<string, unknown> = {}) => createFakeLink({ 'get-project-plan': data, 'apply-plan-ops': { ok: true }, ...answers });
const firstOf = (value: unknown): unknown => (isList(value) ? value[0] : undefined);
const changes = (fake: ReturnType<typeof link>) => fake.callsOf('apply-plan-ops').map((params) => firstOf(params[1]));

test('the plan: tick, edit, add, delete, archive, move, start and fold', async () => {
  const fake = link();
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake, { width: 100, height: 30 });
  const frame = await screen.frame();
  assert.match(frame, /Plan · 2 of 4 done · 1 in the archive/);
  await screen.press('space');
  await screen.press('e');
  await screen.type(' now');
  await screen.press('return');
  await screen.press('a');
  await screen.type('Fourth');
  await screen.press('return');
  await shifted(screen, 'a');
  await screen.type('Later phase');
  await screen.press('return');
  await screen.press('x', 'y');
  await screen.press('r');
  await screen.press('shift+down');
  assert.deepEqual(changes(fake), [
    { op: 'set_done', id: 'p1', done: true },
    { op: 'set_text', id: 'p1', text: 'Set up now' },
    { op: 'add_item', phase: 'p1', text: 'Fourth' },
    { op: 'add_phase', text: 'Later phase' },
    { op: 'delete', id: 'p1' },
    { op: 'archive', id: 'p1' },
    { op: 'move', id: 'p1', after: 'p2' },
  ]);
  await screen.press('s');
  assert.equal(screen.place().viewId, 'sessions.new');
  assert.equal(screen.place().target.focusOn?.['planFile'], 'plan');
  await screen.press('return');
  assert.ok(!(await screen.frame()).includes('Set up first'));
  // The archived phases are listed until the user hides them.
  assert.match(await screen.frame(), /Old/);
  await screen.press('v');
  assert.ok(!(await screen.frame()).includes('Old'));
  await screen.destroy();
});

test('d draws the lessons of a phase that is done or archived, and of no other row', async () => {
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, link());
  const offered = (): boolean => screen.hints().some((hint) => hint.label === 'draw the lessons');
  assert.ok(!offered());
  await screen.press('down', 'down', 'down', 'd');
  assert.deepEqual(screen.place(), { viewId: 'agents.learn', target: { focusOn: { mode: 'lessons', projectId: 'w', phaseId: 'p2', phaseTitle: 'Build' } } });
  await screen.destroy();
});

test('the plan: an edit left, a delete refused and a refusal of the computer', async () => {
  const fake = link({ 'apply-plan-ops': { error: 'The plan moved' } });
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
  await screen.press('e', 'escape');
  await screen.press('e', 'return');
  await screen.press('x', 'n');
  await screen.press('shift+up');
  assert.equal(changes(fake).length, 0);
  await screen.press('space');
  assert.match(await screen.frame(), /The plan moved/);
  fake.answer('apply-plan-ops', () => {
    throw new Error('No engine');
  });
  await screen.press('space');
  assert.match(await screen.frame(), /No engine/);
  await screen.destroy();
});

test('the todos: add, tick the archive in, and a plan still in files cannot change', async () => {
  const fake = link();
  const screen = await renderView(view('plan.todos'), { projectId: 'w' }, fake);
  assert.match(await screen.frame(), /Todos · 2 open/);
  await screen.press('a');
  await screen.type('New one');
  await screen.press('return');
  assert.deepEqual(changes(fake), [{ op: 'add_todo', text: 'New one' }]);
  await screen.press('v');
  assert.match(await screen.frame(), /Ship/);
  fake.emit('project-plan-changed', 'w');
  await screen.destroy();
  const files = link({ 'get-project-plan': { ...data, todos: [{ line: 1, text: 'Old', done: false }], error: 'The move failed' } });
  const old = await renderView(view('plan.todos'), {}, files);
  await old.press('space');
  const frame = await old.frame();
  assert.match(frame, /still in files/);
  assert.match(frame, /The move failed/);
  await old.destroy();
});

test('“New” of the desktop adds a phase on the plan and a todo on the todos', async () => {
  for (const [id, title, change] of [
    ['plan.plan', 'New phase', { op: 'add_phase', text: 'More' }],
    ['plan.todos', 'New todo', { op: 'add_todo', text: 'More' }],
  ] as const) {
    const fake = link({ 'get-project-plan': { ...data, plan: { phases: [], done: 0, total: 0, next: null } } });
    const screen = await renderView(view(id), { projectId: 'w' }, fake);
    const [command] = screen.hosts.stores.commands.offered.get().flat();
    assert.equal(command?.id, 'new');
    await screen.run(() => command.run());
    assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, title);
    await screen.type('More');
    await screen.press('return');
    assert.deepEqual(changes(fake), [change]);
    await screen.destroy();
  }
});

test('an empty plan offers a first phase, and a failed read says so', async () => {
  const fake = link({ 'get-project-plan': { ...data, plan: { phases: [], done: 0, total: 0, next: null } } });
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
  await screen.press('a');
  await screen.type('First');
  await screen.press('return');
  assert.deepEqual(changes(fake), [{ op: 'add_phase', text: 'First' }]);
  await screen.destroy();
  const broken = createFakeLink({});
  const failed = await renderView(view('plan.plan'), { projectId: 'w' }, broken);
  assert.match(await failed.frame(), /No answer for get-project-plan/);
  await failed.destroy();
});

/** The plan once `gone` was deleted by another: a phase, an item of it, or a todo. */
const without = (gone: string): ProjectPlan => ({
  ...data,
  todos: data.todos.filter((todo) => todo.id !== gone),
  plan: { ...data.plan, phases: data.plan.phases.filter((one) => one.id !== gone).map((one) => ({ ...one, items: one.items.filter((item) => item.id !== gone) })) },
});

/** The first change is refused, as when what it goes to was deleted under the dialog; the plan is then without it. */
function deleted(gone: string): ReturnType<typeof link> {
  let tries = 0;
  const fake = link();
  fake.answer('apply-plan-ops', () => {
    tries += 1;
    if (tries > 1) return { ok: true };
    fake.answer('get-project-plan', without(gone));
    return { error: `"id": ${gone} is deleted.` };
  });
  return fake;
}

type Drawn = Awaited<ReturnType<typeof renderView>>;
const topOf = (screen: Drawn) => screen.hosts.dialogs.asked.get()[0];
const titleOfTop = (screen: Drawn): string => String(topOf(screen)?.title);
const askedOfTop = (screen: Drawn): string[] => {
  const top = topOf(screen);
  return top?.kind === 'prompt' ? [top.title, top.label, top.initial] : [];
};
const offeredIds = (screen: Drawn): string[] => {
  const top = topOf(screen);
  return top?.kind === 'pick' ? top.choices.map((choice) => choice.id) : [];
};
const reply = (screen: Drawn, value: string | null): Promise<void> =>
  screen.run(() => {
    const top = topOf(screen);
    if (top && top.kind !== 'confirm') top.answer(value);
  });

test('a new item whose phase was deleted meanwhile comes back, to go to another phase', async () => {
  const fake = deleted('p1');
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake, { width: 100, height: 30 });
  await screen.press('a');
  await screen.type('Fourth');
  await screen.press('return');
  assert.deepEqual(askedOfTop(screen), ['New item', 'The phase “Set up” was deleted meanwhile. Your text is here.', 'Fourth']);
  assert.doesNotMatch(await screen.frame(), /is deleted\./);
  await reply(screen, 'Fourth');
  assert.equal(titleOfTop(screen), 'Add it to which phase?');
  // The archived phase takes no new work.
  assert.deepEqual(offeredIds(screen), ['p2', 'p4', '']);
  await reply(screen, 'p2');
  assert.deepEqual(changes(fake).at(-1), { op: 'add_item', phase: 'p2', text: 'Fourth' });
  assert.equal(topOf(screen), undefined);
  await screen.destroy();
});

test('the text can go to a new phase, and stays until the user lets it go', async () => {
  const fake = deleted('p1');
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
  await screen.press('a');
  await screen.type('Fourth');
  await screen.press('return');
  await reply(screen, 'Fourth');
  await reply(screen, '');
  assert.equal(titleOfTop(screen), 'New phase');
  // Left, it is back to the choice.
  await reply(screen, null);
  assert.equal(titleOfTop(screen), 'Add it to which phase?');
  await reply(screen, '');
  await reply(screen, 'Fresh');
  assert.deepEqual(fake.callsOf('apply-plan-ops').at(-1)?.[1], [
    { op: 'add_phase', text: 'Fresh', ref: 'new' },
    { op: 'add_item', phase: 'new', text: 'Fourth' },
  ]);
  await screen.destroy();
});

test('an edit of what was deleted meanwhile is offered as a new entry of its kind', async () => {
  for (const [keys, gone, title, words] of [
    [['down'], 'p1a', 'New item', 'The item “Set up first” was deleted meanwhile. Your text is here.'],
    [[], 'p1', 'New phase', 'The phase “Set up” was deleted meanwhile. Your text is here.'],
  ] as const) {
    const fake = deleted(gone);
    const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
    if (keys.length) await screen.press(...keys);
    await screen.press('e');
    await screen.type(' now');
    await screen.press('return');
    assert.deepEqual(askedOfTop(screen).slice(0, 2), [title, words]);
    await reply(screen, null);
    assert.equal(changes(fake).length, 1);
    await screen.destroy();
  }
});

test('a phase deleted under its edit is added again as a new phase', async () => {
  const fake = deleted('p1');
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
  await screen.press('e');
  await screen.type(' now');
  await screen.press('return');
  await reply(screen, 'Set up now');
  assert.deepEqual(changes(fake).at(-1), { op: 'add_phase', text: 'Set up now' });
  await screen.destroy();
});

test('a todo deleted under its edit is added again, and an item left at the choice of phase goes nowhere', async () => {
  const todo = deleted('t1');
  const todos = await renderView(view('plan.todos'), { projectId: 'w' }, todo);
  await todos.press('e');
  await todos.type(' now');
  await todos.press('return');
  assert.equal(titleOfTop(todos), 'New todo');
  await reply(todos, 'Write docs now');
  assert.deepEqual(changes(todo).at(-1), { op: 'add_todo', text: 'Write docs now' });
  await todos.destroy();
  const item = deleted('p1');
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, item);
  await screen.press('a');
  await screen.type('Fourth');
  await screen.press('return');
  await reply(screen, 'Fourth');
  await reply(screen, null);
  assert.equal(changes(item).length, 1);
  await screen.destroy();
});

test('a text refused for another reason, or of a plan that cannot be read, is said and not asked again', async () => {
  for (const read of [data, { ...data, error: 'The move failed' }, () => Promise.reject(new Error('gone'))]) {
    const fake = link();
    fake.answer('apply-plan-ops', () => {
      fake.answer('get-project-plan', read);
      return { error: 'The text is too long' };
    });
    const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
    await screen.press('a');
    await screen.type('Fourth');
    await screen.press('return');
    assert.equal(topOf(screen), undefined);
    assert.equal(screen.hosts.dialogs.notice.get()?.text, 'The text is too long');
    await screen.destroy();
  }
});

test('an engine that does not answer a new text is said, for an item and for a todo', async () => {
  for (const id of ['plan.plan', 'plan.todos']) {
    const fake = link({
      'apply-plan-ops': () => {
        throw new Error('No engine');
      },
    });
    const screen = await renderView(view(id), { projectId: 'w' }, fake);
    await screen.press('a');
    await screen.type('Fourth');
    await screen.press('return');
    assert.equal(screen.hosts.dialogs.notice.get()?.text, 'No engine');
    assert.equal(topOf(screen), undefined);
    await screen.destroy();
  }
});

test('a new phase with the text in it that is refused is said', async () => {
  const fake = deleted('p1');
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, fake);
  await screen.press('a');
  await screen.type('Fourth');
  await screen.press('return');
  await reply(screen, 'Fourth');
  await reply(screen, '');
  fake.answer('apply-plan-ops', { error: 'The plan is full' });
  await reply(screen, 'Fresh');
  assert.equal(topOf(screen), undefined);
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'The plan is full');
  await screen.destroy();
});
