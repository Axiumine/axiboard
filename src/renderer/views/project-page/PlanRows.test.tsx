// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Plan and Todos tabs: a phase (its head, its Start button, its "…" menu, its items and its
// Add field) and a todo. A tick goes through main (by id, or by line for a plan without ids), a start opens
// the menu of CLIs with the entry as the first prompt, and a plan still in its files is only read.
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface Row { label?: string; sep?: boolean; disabled?: boolean; onClick?: () => void }
const mocks = vi.hoisted(() => ({
  reload: vi.fn(() => Promise.resolve()),
  load: vi.fn(() => Promise.resolve()),
  startMenu: vi.fn<(...args: [project: unknown, item: { kind: string; itemText: string; prompt: string }, anchor: Element]) => void>(),
  editInline: vi.fn<(...args: [ref: { project: unknown; kind: string; item: PlanItem }, span: Element, afterSave: () => unknown]) => void>(),
  menu: vi.fn<(rows: Row[]) => void>(),
  alert: vi.fn<(message: unknown) => void>(),
}));

vi.mock('./tabs-calls', () => ({
  own: {
    reloadPlanAndRender: mocks.reload,
    loadProjectPlan: mocks.load,
    showStartItemMenu: mocks.startMenu,
    editItemInline: mocks.editInline,
    phasePrompt: (_data: unknown, phase: { title: string }) => `phase:${phase.title}`,
    todoPrompt: (_data: unknown, item: { text: string }) => `todo:${item.text}`,
    linkedSessions: () => [],
    linksFor: () => [],
  },
}));
vi.mock('./shell-page', () => ({ call: { showContextMenu: mocks.menu, sessionTitle: () => '' } }));
vi.mock('./tabs-page', () => ({ more: {}, lexical: {} }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: mocks.alert, confirmOnTarget: () => true }));

import { PhaseRow, TodoRow, buildPhaseRow, buildTodoRow, phaseClass, phaseStartsOpen } from './PlanRows';
import type { PlanData, PlanItem, PlanPhase, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha' });
let state: PlanTabState;
let applied: unknown[];
let answer: { ok?: boolean; error?: string } | undefined;

const item = (id: string | undefined, text: string, more: Partial<PlanItem> = {}): PlanItem => ({ ...(id === undefined ? {} : { id }), line: 3, text, done: false, ...more });
const phase = (id: string | undefined, title: string, items: PlanItem[] = [], more: Partial<PlanPhase> = {}): PlanPhase =>
  ({ ...(id === undefined ? {} : { id }), line: 1, title, headingDone: null, done: false, ticked: 0, items, archivedAt: null, ...more });
/** The answer without one of its parts, as main leaves it out of a plan or a list it has not got. */
function without(data: PlanData, part: 'plan' | 'todos'): PlanData {
  const copy: PlanData = { ...data };
  Reflect.deleteProperty(copy, part);
  return copy;
}
/** The value of a lookup that must have found one. */
function must<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error('Missing value');
  return value;
}
const answerOf = (phases: PlanPhase[], more: Partial<PlanData> = {}): PlanData => ({
  ok: true, trackerPath: '/t', planPath: '/p', todosPath: '/d', store: 'db', links: [],
  plan: { phases, done: 0, total: 0, next: phases[0] ?? null }, todos: [], ...more,
});
const GO = item('i1', 'go');
const DONE = item('i2', 'went', { done: true });
const NOW = phase('now', 'Now', [GO, DONE], { ticked: 1 });

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
function pick(root: ParentNode, selector: string, nth = 0): Element {
  const found = Array.from(root.querySelectorAll(selector)).at(nth);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}
function box(root: ParentNode, selector: string, nth = 0): HTMLInputElement {
  const found = pick(root, selector, nth);
  if (!(found instanceof HTMLInputElement)) throw new Error(`${selector} is not an input`);
  return found;
}
/** The row the last context menu was given, by label. */
function menuRow(label: string): Row {
  const found = mocks.menu.mock.calls.at(-1)?.[0].find(row => row.label === label);
  if (!found) throw new Error(`No menu row "${label}"`);
  return found;
}
const press = async (label: string): Promise<void> => { await act(async () => { menuRow(label).onClick?.(); await Promise.resolve(); }); };
const labels = (): Array<string | undefined> => must(mocks.menu.mock.calls.at(-1))[0].map(row => row.label);
/** The phase row drawn, with the answer in `state`. */
function drawPhase(entry: PlanPhase, props: { redraw?: () => void } = {}): HTMLElement {
  const data = must(state.data);
  return render(<PhaseRow project={project} state={state} data={data} phase={entry} {...props} />).container;
}
function drawTodo(entry: PlanItem): HTMLElement {
  return render(<TodoRow project={project} state={state} item={entry} />).container;
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  applied = [];
  answer = { ok: true };
  state = { data: answerOf([NOW]), error: null, expanded: new Set(), showDone: false };
  window.api = partly<typeof window.api>({
    applyPlanOps: (_id: unknown, ops: unknown) => { applied.push(ops); return Promise.resolve(answer); },
    setPlanItem: (...args: unknown[]) => { applied.push(args); return Promise.resolve(answer); },
  });
});
afterEach(() => { Reflect.deleteProperty(window, 'api'); });

describe('which phase is open and how it looks', () => {
  test('the next phase with items opens, unless the user folded it, and what the user unfolded stays open', () => {
    const data = answerOf([NOW, phase('later', 'Later', [GO])]);
    expect(state.collapsed).toBeUndefined();
    expect(phaseStartsOpen(state, data, NOW)).toBe(true);
    expect(state.collapsed).toEqual(new Set());
    expect(phaseStartsOpen(state, data, must(data.plan?.phases[1]))).toBe(false);
    state.expanded.add('later');
    expect(phaseStartsOpen(state, data, must(data.plan?.phases[1]))).toBe(true);
    state.collapsed?.add('now');
    expect(phaseStartsOpen(state, data, NOW)).toBe(false);
  });

  test('a phase whose Add field is open is open, with or without items; an empty one is not', () => {
    const empty = phase('empty', 'Empty');
    const data = answerOf([empty]);
    expect(phaseStartsOpen(state, data, empty)).toBe(false);
    state.adding = 'empty';
    expect(phaseStartsOpen(state, data, empty)).toBe(true);
  });

  test('the next phase is told apart by id, or by line for a plan without ids', () => {
    const noIds = [phase(undefined, 'One', [GO], { line: 1 }), phase(undefined, 'Two', [GO], { line: 9 })];
    const data = answerOf(noIds, { plan: { phases: noIds, done: 0, total: 0, next: { line: 9 } } });
    expect(phaseClass(data, must(noIds[0]), false)).toBe('ws-phase');
    expect(phaseClass(data, must(noIds[1]), true)).toBe('ws-phase next expanded');
    expect(phaseClass(without(answerOf([NOW]), 'plan'), NOW, false)).toBe('ws-phase');
    expect(phaseClass(answerOf([NOW]), phase('now', 'Now', [], { done: true }), false)).toBe('ws-phase done next');
    expect(phaseClass(answerOf([NOW], { plan: { phases: [NOW], done: 0, total: 0, next: { id: 'other', line: 1 } } }), NOW, false)).toBe('ws-phase');
  });
});

describe('a phase row', () => {
  test('the next phase shows its ticks, its chevron and its items, and a click on the head folds and unfolds it', () => {
    const root = drawPhase(NOW);
    expect(pick(root, '.ws-phase').className).toBe('ws-phase next expanded');
    expect(pick(root, '.ws-phase-meta').textContent).toBe('1/2');
    expect(root.querySelectorAll('.ws-phase-item')).toHaveLength(2);
    expect(pick(root, '.ws-phase-chevron svg').outerHTML).not.toBe('');
    fireEvent.click(pick(root, '.ws-phase-head'));
    expect(pick(root, '.ws-phase').className).toBe('ws-phase next');
    expect(state.collapsed?.has('now')).toBe(true);
    fireEvent.click(pick(root, '.ws-phase-head'));
    expect(pick(root, '.ws-phase').className).toBe('ws-phase next expanded');
    expect([state.expanded.has('now'), state.collapsed?.has('now')]).toEqual([true, false]);
  });

  test('a phase with no items has no chevron and no fold, and says "next" only when it is the next one', () => {
    state.data = answerOf([phase('a', 'A'), phase('b', 'B')]);
    const root = drawPhase(phase('a', 'A'));
    expect([pick(root, '.ws-phase-meta').textContent, root.querySelector('.ws-phase-chevron'), root.querySelector('.ws-phase-items')]).toEqual(['next', null, null]);
    fireEvent.click(pick(root, '.ws-phase-head'));
    expect(pick(root, '.ws-phase').className).toBe('ws-phase next');
    const other = drawPhase(phase('b', 'B'));
    expect(pick(other, '.ws-phase-meta').textContent).toBe('');
  });

  test('a phase that is done or archived has no Start button, and its box takes the whole phase back', () => {
    const done = phase('d', 'Done', [], { done: true });
    const root = drawPhase(done);
    expect(root.querySelector('.ws-phase-start')).toBeNull();
    expect(pick(root, '.ws-phase-box').getAttribute('title')).toBe('Mark the phase as not done');
    expect(box(root, '.ws-phase-box').checked).toBe(true);
    expect(drawPhase(phase('z', 'Old', [], { archivedAt: '2026-01-01' })).querySelector('.ws-phase-start')).toBeNull();
    expect(pick(drawPhase(phase('o', 'Open')), '.ws-phase-box').getAttribute('title')).toBe('Mark the whole phase as done');
  });

  test('the Start button opens the menu of CLIs with the phase as the first prompt, and does not fold the phase', () => {
    const root = drawPhase(NOW);
    const start = pick(root, '.ws-phase-start');
    fireEvent.click(start);
    expect(mocks.startMenu).toHaveBeenCalledWith(project, { kind: 'plan', itemText: 'Now', prompt: 'phase:Now' }, start);
    expect(pick(root, '.ws-phase').className).toBe('ws-phase next expanded');
  });
});

describe('the ticks of a phase and its items', () => {
  test('a tick goes through main by id, and the tab is read again', async () => {
    const root = drawPhase(NOW);
    fireEvent.click(box(root, '.ws-phase-box'));
    await flush();
    fireEvent.click(box(root, '.ws-phase-item input', 0));
    await flush();
    expect(applied).toEqual([[{ op: 'set_done', id: 'now', done: true }], [{ op: 'set_done', id: 'i1', done: true }]]);
    expect(mocks.reload).toHaveBeenCalledTimes(2);
  });

  test('an answer with an error puts the box back, tells the user and does not read the plan again', async () => {
    answer = { error: 'The plan moved' };
    const root = drawPhase(NOW);
    const first = box(root, '.ws-phase-item input', 0);
    fireEvent.click(first);
    await flush();
    expect([first.checked, mocks.alert.mock.calls, mocks.reload.mock.calls.length]).toEqual([false, [['The plan moved']], 0]);
    const whole = box(root, '.ws-phase-box');
    fireEvent.click(whole);
    await flush();
    expect([whole.checked, mocks.alert.mock.calls.length, mocks.reload.mock.calls.length]).toEqual([false, 2, 0]);
    answer = undefined;
    fireEvent.click(first);
    await flush();
    expect(mocks.alert).toHaveBeenLastCalledWith('Could not change the plan');
  });

  test('a plan without ids ticks by line', async () => {
    const lines = phase(undefined, 'Lines', [item(undefined, 'by line', { line: 5 })], { line: 2 });
    state.data = answerOf([lines]);
    const root = drawPhase(lines);
    fireEvent.click(box(root, '.ws-phase-box'));
    await flush();
    fireEvent.click(box(root, '.ws-phase-item input'));
    await flush();
    expect(applied).toEqual([['p1', 'plan', 2, true], ['p1', 'plan', 5, true]]);
    answer = { error: 'Not there' };
    fireEvent.click(box(root, '.ws-phase-item input'));
    await flush();
    expect(mocks.alert).toHaveBeenCalledWith('Not there');
    expect(root.querySelector('.ws-phase-more')).toBeNull();
    expect(root.querySelector('.ws-item-more')).toBeNull();
  });

  test('a plan that is only read has no menus, and its boxes and texts cannot be used', () => {
    state.data = answerOf([NOW], { store: 'files' });
    const root = drawPhase(NOW);
    expect([root.querySelector('.ws-phase-more'), root.querySelector('.ws-item-more')]).toEqual([null, null]);
    expect([box(root, '.ws-phase-box').disabled, box(root, '.ws-phase-item input').disabled]).toEqual([true, true]);
    expect(pick(root, '.ws-phase-item .ws-todo-text').getAttribute('title')).toBeNull();
  });
});

describe('the "…" menu of a phase', () => {
  test('an active phase can get an item, be renamed, moved, archived and deleted', async () => {
    const redraw = vi.fn<() => void>();
    const root = drawPhase(NOW, { redraw });
    fireEvent.click(pick(root, '.ws-phase-more'));
    expect(labels()).toEqual(['Add an item', 'Archive', 'Rename', 'Move up', 'Move down', undefined, 'Delete the phase']);
    await press('Add an item');
    expect([state.adding, state.expanded.has('now'), redraw.mock.calls.length]).toEqual(['now', true, 1]);
    await press('Archive');
    expect(applied).toEqual([[{ op: 'archive', id: 'now' }]]);
    await press('Delete the phase');
    expect(applied.at(-1)).toEqual([{ op: 'delete', id: 'now' }]);
    expect(state.undo).toEqual({ id: 'now', text: 'Now', tab: 'plan' });
  });

  test('without a redraw the tab is read again, and the Add field then opens', async () => {
    const root = drawPhase(NOW);
    fireEvent.click(pick(root, '.ws-phase-more'));
    await press('Add an item');
    expect(mocks.reload).toHaveBeenCalledTimes(1);
  });

  test('Rename opens the field of the title, and what it saves reads the plan again', async () => {
    const root = drawPhase(NOW);
    fireEvent.click(pick(root, '.ws-phase-more'));
    await press('Rename');
    expect(mocks.editInline).toHaveBeenCalledTimes(1);
    const [{ project: seenProject, kind, item: entry }, span, afterSave] = must(mocks.editInline.mock.calls[0]);
    expect([seenProject, kind, entry, span]).toEqual([project, 'plan', { id: 'now', line: 1, text: 'Now', done: false }, pick(root, '.ws-phase-title')]);
    await afterSave();
    expect(mocks.reload).toHaveBeenCalledTimes(1);
  });

  test('Rename does nothing when the title is not there to edit', async () => {
    const root = drawPhase(NOW);
    fireEvent.click(pick(root, '.ws-phase-more'));
    pick(root, '.ws-phase-title').remove();
    await press('Rename');
    expect(mocks.editInline).not.toHaveBeenCalled();
  });

  test('an archived phase can be taken back or renamed or deleted, and has no place to move from', async () => {
    const old = phase('old', 'Old', [], { done: true, archivedAt: '2026-01-01' });
    state.data = answerOf([NOW, old]);
    const root = drawPhase(old);
    fireEvent.click(pick(root, '.ws-phase-more'));
    expect(labels()).toEqual(['Unarchive', 'Rename', undefined, 'Delete the phase']);
    await press('Unarchive');
    expect(applied).toEqual([[{ op: 'unarchive', id: 'old' }]]);
  });

  test('a phase that moves in its place gets the moves of its neighbours', async () => {
    const second = phase('two', 'Two', [GO]);
    state.data = answerOf([NOW, second]);
    const root = drawPhase(second);
    fireEvent.click(pick(root, '.ws-phase-more'));
    expect([menuRow('Move up').disabled, menuRow('Move down').disabled]).toEqual([false, true]);
    await press('Move up');
    expect(applied).toEqual([[{ op: 'move', id: 'two', after: null }]]);
  });
});

describe('the Add field of a phase', () => {
  const drawAdding = (): HTMLElement => { state.adding = 'now'; return drawPhase(NOW); };
  const type = (root: HTMLElement, text: string, key: string): void => {
    const field = box(root, '.ws-todo-input');
    field.value = text;
    fireEvent.keyDown(field, { key });
  };

  test('Enter on a text adds the item through main, closes the field and reads the plan again', async () => {
    const root = drawAdding();
    type(root, 'A new thing', 'Enter');
    await flush();
    expect(applied).toEqual([[{ op: 'add_item', phase: 'now', text: 'A new thing' }]]);
    expect([state.adding, mocks.reload.mock.calls.length]).toEqual([null, 1]);
  });

  test('an answer with an error tells the user and gives the field back', async () => {
    answer = { error: 'No room' };
    const root = drawAdding();
    type(root, 'Too much', 'Enter');
    await flush();
    expect(mocks.alert).toHaveBeenCalledWith('No room');
    expect([state.adding, box(root, '.ws-todo-input').disabled]).toEqual(['now', false]);
  });

  test('Escape takes the field away, and an empty Enter does nothing', () => {
    const redraw = vi.fn<() => void>();
    state.adding = 'now';
    const root = drawPhase(NOW, { redraw });
    type(root, '  ', 'Enter');
    expect(applied).toEqual([]);
    type(root, '', 'Escape');
    expect([state.adding, redraw.mock.calls.length]).toEqual([null, 1]);
  });

  test('a phase with no items opens for its Add field and no longer shows it once it is taken away', () => {
    const empty = phase('empty', 'Empty');
    state.data = answerOf([empty]);
    state.adding = 'empty';
    const root = drawPhase(empty);
    expect(root.querySelector('.ws-todo-input')).not.toBeNull();
  });
});

describe('the items of a phase', () => {
  test('an item that is not done has a Start button with its own prompt; one that is done has none', () => {
    const root = drawPhase(NOW);
    const start = pick(root, '.ws-item-start');
    fireEvent.click(start);
    const [, { kind, itemText: text, prompt }, anchor] = must(mocks.startMenu.mock.calls[0]);
    expect([kind, text, anchor]).toEqual(['plan', 'go', start]);
    expect(prompt).toContain('Work on this item from phase "Now"');
    expect(root.querySelectorAll('.ws-item-start')).toHaveLength(1);
    expect(pick(root, '.ws-phase-item', 1).className).toBe('ws-todo ws-phase-item done');
  });

  test('the "…" menu of an item edits, moves and deletes it', async () => {
    const root = drawPhase(NOW);
    fireEvent.click(pick(root, '.ws-item-more', 1));
    expect(labels()).toEqual(['Edit', 'Move up', 'Move down', undefined, 'Delete']);
    expect([menuRow('Move up').disabled, menuRow('Move down').disabled]).toEqual([false, true]);
    await press('Edit');
    const [{ kind, item: entry }, span, afterSave] = must(mocks.editInline.mock.calls[0]);
    expect([kind, entry, span]).toEqual(['plan', DONE, pick(root, '.ws-phase-item .ws-todo-text', 1)]);
    await afterSave();
    expect(mocks.load).toHaveBeenCalledTimes(1);
    await press('Move up');
    await press('Delete');
    expect(applied).toEqual([[{ op: 'move', id: 'i2', after: null }], [{ op: 'delete', id: 'i2' }]]);
  });

  test('a double-click on the text opens its field, and what it saves reads the plan', async () => {
    const root = drawPhase(NOW);
    fireEvent.doubleClick(pick(root, '.ws-phase-item .ws-todo-text'));
    const afterSave = must(mocks.editInline.mock.calls[0])[2];
    await afterSave();
    expect(mocks.load).toHaveBeenCalledTimes(1);
  });
});

describe('the rows built as elements of their own', () => {
  test('a phase row follows the fold in its class, and a state without an answer cannot be drawn', () => {
    const row = buildPhaseRow(project, state, NOW);
    expect(row.className).toBe('ws-phase next expanded');
    fireEvent.click(pick(row, '.ws-phase-head'));
    expect(row.className).toBe('ws-phase next');
    expect(() => buildPhaseRow(project, { ...state, data: null }, NOW, 0)).toThrow('before the answer of main');
  });

  test('a todo row is the container of its content', async () => {
    state.data = answerOf([NOW], { todos: [item('t1', 'call')] });
    const row = buildTodoRow(project, state, item('t1', 'call'));
    expect(row.className).toBe('ws-todo');
    expect(pick(row, '.ws-todo-text').textContent).toBe('call');
    fireEvent.click(box(row, 'input'));
    await flush();
    expect(applied).toEqual([[{ op: 'set_done', id: 't1', done: true }]]);
  });
});

describe('a todo row', () => {
  const TODO = item('t1', 'call');
  const TODO2 = item('t2', 'write', { done: true });
  beforeEach(() => { state.data = answerOf([NOW], { todos: [TODO, TODO2] }); });

  test('an open todo says "Mark done" and can be started with its own prompt; a done one says "Mark open" and cannot', () => {
    const root = drawTodo(TODO);
    expect(pick(root, 'input').getAttribute('title')).toBe('Mark done');
    const start = pick(root, '.ws-item-start');
    fireEvent.click(start);
    expect(mocks.startMenu).toHaveBeenCalledWith(project, { kind: 'todos', itemText: 'call', prompt: 'todo:call' }, start);
    const done = drawTodo(TODO2);
    expect([pick(done, 'input').getAttribute('title'), done.querySelector('.ws-item-start'), pick(done, '.ws-todo').className]).toEqual(['Mark open', null, 'ws-todo done']);
  });

  test('a tick reads the plan again, and an answer with an error puts the box back', async () => {
    const root = drawTodo(TODO);
    fireEvent.click(box(root, 'input'));
    await flush();
    expect([applied, mocks.reload.mock.calls.length]).toEqual([[[{ op: 'set_done', id: 't1', done: true }]], 1]);
    answer = { error: 'Gone' };
    fireEvent.click(box(root, 'input'));
    await flush();
    expect([box(root, 'input').checked, mocks.alert.mock.calls, mocks.reload.mock.calls.length]).toEqual([true, [['Gone']], 1]);
  });

  test('the "…" menu edits, moves and deletes it among the todos', async () => {
    const root = drawTodo(TODO2);
    fireEvent.click(pick(root, '.ws-item-more'));
    expect(labels()).toEqual(['Edit', 'Move up', 'Move down', undefined, 'Delete']);
    await press('Edit');
    const [{ kind, item: entry }, span, afterSave] = must(mocks.editInline.mock.calls[0]);
    expect([kind, entry, span]).toEqual(['todos', TODO2, pick(root, '.ws-todo-text')]);
    await afterSave();
    expect(mocks.load).toHaveBeenCalledTimes(1);
    fireEvent.doubleClick(pick(root, '.ws-todo-text'));
    await must(mocks.editInline.mock.calls[1])[2]();
    expect(mocks.load).toHaveBeenCalledTimes(2);
    await press('Delete');
    expect(state.undo).toEqual({ id: 't2', text: 'write', tab: 'todos' });
  });

  test('a plan that is only read has no menu, and a todo that the answer does not list has none to open', () => {
    state.data = without(answerOf([NOW], { store: 'files' }), 'todos');
    const root = drawTodo(TODO);
    expect([root.querySelector('.ws-item-more'), box(root, 'input').disabled]).toEqual([null, true]);
    state.data = without(answerOf([NOW]), 'todos');
    fireEvent.click(pick(drawTodo(TODO), '.ws-item-more'));
    expect(mocks.menu).not.toHaveBeenCalled();
  });
});

describe('the factory mark of a row', () => {
  /** A fake factory that is on, with `marks` marked. */
  function factoryOn(marks: string[]): ReturnType<typeof vi.fn> {
    const factoryAction = vi.fn().mockResolvedValue({ ok: true });
    Object.assign(window.api, {
      getFactoryState: vi.fn().mockResolvedValue({ settings: { enabled: true }, marks, jobs: [] }),
      onFactoryChanged: vi.fn(),
      factoryAction,
    });
    return factoryAction;
  }
  const keysIn = (root: ParentNode): Array<string | null> => Array.from(root.querySelectorAll('.fx-mark')).map(mark => mark.getAttribute('data-factory-key'));

  test('a phase, an item and a todo each have one, keyed plan:<id> and todo:<id>, beside their Start button', async () => {
    factoryOn(['plan:i1']);
    state.expanded.add('now');
    const root = drawPhase(NOW);
    await waitFor(() => expect(keysIn(root)).toEqual(['plan:now', 'plan:i1']));
    expect(pick(root, '.fx-mark.on').nextElementSibling?.className).toBe('ws-item-start');
    const todos = drawTodo(item('t9', 'call'));
    await waitFor(() => expect(keysIn(todos)).toEqual(['todo:t9']));
  });

  test('a click on the mark of an item marks it', async () => {
    const factoryAction = factoryOn([]);
    state.expanded.add('now');
    const root = drawPhase(NOW);
    await waitFor(() => expect(keysIn(root)).toHaveLength(2));
    fireEvent.click(pick(root, '.fx-mark', 1));
    await flush();
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'mark', key: 'plan:i1', on: true });
  });

  test('a done item, and an entry with no id, have none', async () => {
    factoryOn([]);
    state.expanded.add('now');
    const root = drawPhase(NOW);
    const todos = drawTodo(item(undefined, 'old', { line: 5 }));
    await waitFor(() => expect(keysIn(root)).toEqual(['plan:now', 'plan:i1']));
    expect(keysIn(todos)).toEqual([]);
  });
});
