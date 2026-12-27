// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The archive in the Plan and Todos tabs: the window has the archived phases and todos
// only while it lists them (Show archived, kept for every project), the progress counts it all the same, and a phase goes there and comes
// back from its "…" menu.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface Row {
  label?: string;
  sep?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}
const calls = vi.hoisted(() => ({ reload: 0, menu: [] as Row[], files: new Map<string, { content: string }>() }));

vi.mock('./tabs-calls', () => ({
  own: {
    reloadPlanAndRender: () => {
      calls.reload += 1;
      return Promise.resolve();
    },
    planState: () => state,
    fileKey: (project: { id: string }, name: string) => `${project.id}:${name}`,
    linksFor: () => [],
    linkedSessions: () => [],
  },
}));
vi.mock('./shell-page', () => ({
  call: {
    showContextMenu: (items: Row[]) => {
      calls.menu = items;
    },
  },
}));
vi.mock('./tabs-page', () => ({ lexical: { sessionMap: () => new Map() }, more: {} }));
vi.mock('./shell-state', () => ({ ui: () => ({ files: calls.files }) }));
vi.mock('./shell-calls', () => ({ own: {} }));

import { PhasesView, TodosView } from './PlanTab';
import { loadProjectPlan, keepShowsArchived, showsArchived } from './plan-model';
import type { PlanData, PlanPhase, PlanTabState } from './plan-model';
import { archivedCounts } from './project-files';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha' });
let state: PlanTabState;

const phase = (id: string, title: string, more: Partial<PlanPhase> = {}): PlanPhase => ({ id, line: 0, title, headingDone: null, done: false, ticked: 0, items: [], archivedAt: null, ...more });
const NOW = phase('now', 'Now', { items: [{ id: 'i1', line: 1, text: 'go', done: false }] });
const OLD = phase('old', 'Old', { done: true, headingDone: true, archivedAt: '2026-01-01T00:00:00.000Z' });
const NEWER = phase('newer', 'Newer', { done: true, headingDone: true, archivedAt: '2026-02-01T00:00:00.000Z' });
const COUNTS = { phases: 2, phasesDone: 2, todos: 3, todosDone: 3 };

/** The answer without the archive, and with it. */
const answer = (phases: PlanPhase[], more: Partial<PlanData> = {}): PlanData => ({
  ok: true,
  trackerPath: '/t',
  planPath: '/p',
  todosPath: '/d',
  store: 'db',
  links: [],
  archive: COUNTS,
  plan: { phases, done: 2, total: 3, next: NOW },
  todos: [{ id: 't1', line: 0, text: 'call', done: false, archivedAt: null }],
  ...more,
});

/** The element the selector finds: the test fails, naming it, when there is none. */
function pick(root: ParentNode, selector: string): Element {
  const found = root.querySelector(selector);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}

/** The checkbox the selector finds. */
function pickBox(root: ParentNode, selector: string): HTMLInputElement {
  const found = pick(root, selector);
  if (!(found instanceof HTMLInputElement)) throw new Error(`${selector} is not an input`);
  return found;
}

/** The value of a lookup that must have found one: the test fails, naming it, when it did not. */
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Missing: ${what}`);
  return value;
}

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const titles = (root: ParentNode) => [...root.querySelectorAll('.ws-phase-title')].map((el) => el.textContent);

/** The tab, drawn again as the page does. */
function draw(View: typeof PhasesView) {
  const view = render(<View project={project} state={state} redraw={() => again()} />);
  const again = () => view.rerender(<View project={project} state={state} redraw={() => again()} />);
  return { root: view.container, again };
}

beforeEach(() => {
  calls.reload = 0;
  calls.menu = [];
  calls.files.clear();
  localStorage.clear();
  state = { data: answer([NOW]), error: null, expanded: new Set(), showDone: false };
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('The archive in the Plan tab', () => {
  test('the archived phases are listed at first, the last archived first, and the progress counts them', () => {
    state.data = answer([OLD, NEWER, NOW]);
    const { root } = draw(PhasesView);
    expect(pick(root, '.ws-card-meta').textContent).toBe('2 of 3 phases');
    expect(pickBox(root, '#plan-show-archived').checked).toBe(true);
    expect(pick(root, '.ws-archive-head').textContent).toBe('Archived2');
    expect(titles(root)).toEqual(['Now', 'Newer', 'Old']);
  });

  test('unticked, they go, for every project and the next start; ticked again, they are asked for', async () => {
    state.data = answer([OLD, NEWER, NOW]);
    const { root, again } = draw(PhasesView);
    fireEvent.click(pick(root, '#plan-show-archived'));
    expect(titles(root)).toEqual(['Now']);
    expect(root.querySelector('#plan-archive')).toBeNull();
    expect([calls.reload, showsArchived()]).toEqual([0, false]);
    // Another project, with the choice kept: its answer has no archive.
    state.data = answer([NOW]);
    const other = draw(PhasesView);
    expect(pickBox(other.root, '#plan-show-archived').checked).toBe(false);
    fireEvent.click(pick(other.root, '#plan-show-archived'));
    await flush();
    expect([calls.reload, showsArchived()]).toEqual([1, true]);
    expect(pick(other.root, '#plan-archive').textContent).toContain('Loading the archive…');
    state.data = answer([OLD, NEWER, NOW]);
    act(() => again());
    expect(titles(root)).toEqual(['Now', 'Newer', 'Old']);
  });

  test('a plan with nothing archived has no such row, and one with everything archived is not an empty plan', () => {
    state.data = answer([NOW], { archive: { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 } });
    const { root, again } = draw(PhasesView);
    expect([root.querySelector('#plan-archive'), root.querySelector('#plan-show-archived')]).toEqual([null, null]);
    state.data = answer([], { plan: { phases: [], done: 2, total: 2, next: null } });
    act(() => again());
    expect(root.querySelector('#plan-archive')).not.toBeNull();
    expect(root.textContent).toContain('No active phase');
    expect(root.textContent).not.toContain('No plan yet');
  });

  test('the "…" menu archives an active phase and takes an archived one back', async () => {
    const ops: unknown[] = [];
    window.api = partly<typeof window.api>({
      applyPlanOps: (_id: unknown, changes: unknown) => {
        ops.push(changes);
        return Promise.resolve({ ok: true });
      },
    });
    state.data = answer([OLD, NOW]);
    const { root } = draw(PhasesView);
    const menus = root.querySelectorAll('.ws-phase-more');
    const [now, old] = [must(menus[0], 'the menu of Now'), must(menus[1], 'the menu of Old')];
    const row = (label: string) => calls.menu.find((item) => item.label === label);
    const press = (label: string): void => {
      must(must(row(label), label).onClick, `${label} click`)();
    };
    fireEvent.click(now);
    expect([must(row('Move up'), 'Move up').disabled, must(row('Move down'), 'Move down').disabled], 'its place is among the active ones').toEqual([true, true]);
    expect(row('Unarchive')).toBeUndefined();
    press('Archive');
    fireEvent.click(old);
    expect([row('Archive'), row('Move up'), row('Add an item')]).toEqual([undefined, undefined, undefined]);
    press('Unarchive');
    await flush();
    expect(ops).toEqual([[{ op: 'archive', id: 'now' }], [{ op: 'unarchive', id: 'old' }]]);
  });
});

describe('The archive in the Todos tab', () => {
  test('Show done counts the archived todos, and asks for them', async () => {
    const { root, again } = draw(TodosView);
    expect(pick(root, '.ws-card-meta').textContent).toBe('1 open · 3 done');
    fireEvent.click(pick(root, '#plan-todo-done'));
    await flush();
    expect(calls.reload).toBe(1);
    const made = ['a', 'b', 'c'].map((text, i) => ({ id: text, line: i, text, done: true, archivedAt: '2026-01-01T00:00:00.000Z' }));
    state.data = answer([NOW], { todos: [...made, { id: 't1', line: 3, text: 'call', done: false, archivedAt: null }] });
    act(() => again());
    expect([...root.querySelectorAll('.ws-todo-text')].map((el) => el.textContent)).toEqual(['a', 'b', 'c', 'call']);
    expect(pick(root, '.ws-card-meta').textContent).toBe('1 open · 3 done');
  });
});

test('the window asks for the archive only while it shows it, and keeps its counts for the rows and the cards', async () => {
  const asked: unknown[] = [];
  window.api = partly<typeof window.api>({
    getProjectPlan: (...args: unknown[]) => {
      asked.push(args);
      return Promise.resolve(answer([OLD, NOW]));
    },
  });
  expect(archivedCounts(project)).toEqual({ phases: 0, phasesDone: 0, todos: 0, todosDone: 0 });
  await loadProjectPlan(project);
  state.onPlanTab = true;
  await loadProjectPlan(project);
  keepShowsArchived(false);
  await loadProjectPlan(project);
  state.showDone = true;
  await loadProjectPlan(project);
  expect(asked).toEqual([
    ['p1', { archive: false }],
    ['p1', { archive: true }],
    ['p1', { archive: false }],
    ['p1', { archive: true }],
  ]);
  expect(archivedCounts(project)).toEqual(COUNTS);
  // What the cards count from has the active phases only, whatever the answer held: the archive is counted once.
  expect(must(calls.files.get('p1:plan-tracker.md'), 'the tracker file').content).toBe('## Now\n- [ ] go\n');
});
