// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan and Todos tabs' views: the loading note, the "…" menu, the archive foot and its tick, a new phase
// (Add field, error, saved), the todos list with its Show done, Add field and messages. The rows and the banners are stand-ins.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  reload: vi.fn(() => Promise.resolve()),
  load: vi.fn(() => Promise.resolve()),
  append: vi.fn((): Promise<boolean> => Promise.resolve(true)),
  menu: vi.fn(),
  alerts: [] as unknown[],
  changePlan: vi.fn((): Promise<string | null> => Promise.resolve(null)),
}));

vi.mock('./tabs-calls', () => ({ own: { reloadPlanAndRender: h.reload, loadProjectPlan: h.load, appendTodo: h.append } }));
vi.mock('./plan-actions', () => ({ showPlanMenu: h.menu }));
vi.mock('./PlanBanners', () => ({ PlanBanners: ({ tab }: { tab: string }) => <i className="stub-banners">{tab}</i> }));
vi.mock('./PlanRows', () => ({
  PhaseRow: ({ phase }: { phase: { title: string } }) => <div className="stub-phase">{phase.title}</div>,
  TodoRow: ({ item }: { item: { text: string } }) => <div className="stub-todo">{item.text}</div>,
}));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('./plan-model', async (importOriginal) => ({ ...(await importOriginal<typeof import('./plan-model')>()), changePlan: h.changePlan }));

import { pick, pickOf } from '../../../../testing/dom-query';
import { PhasesView, PlanLoading, TodosView } from './PlanTab';
import type { PlanData, PlanItem, PlanPhase, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha' });
const flush = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });

const phase = (id: string | undefined, title: string, more: Partial<PlanPhase> = {}): PlanPhase => ({ ...(id === undefined ? {} : { id }), line: 1, title, headingDone: null, done: false, ticked: 0, items: [], archivedAt: null, ...more });
const todo = (id: string | undefined, text: string, more: Partial<PlanItem> = {}): PlanItem => ({ ...(id === undefined ? {} : { id }), line: 5, text, done: false, ...more });
const data = (more: Partial<PlanData> = {}): PlanData => ({ ok: true, trackerPath: '/t', planPath: '/p', todosPath: '/d', store: 'db', ...more });
const stateOf = (answer: PlanData | null, more: Partial<PlanTabState> = {}): PlanTabState => ({ data: answer, error: null, expanded: new Set(), showDone: false, ...more });
const planOf = (phases: PlanPhase[], done = 0): NonNullable<PlanData['plan']> => ({ phases, done, total: phases.length, next: phases[0] ?? null });

beforeEach(() => {
  for (const mock of [h.reload, h.load, h.append, h.menu, h.changePlan]) mock.mockClear();
  h.alerts = [];
  h.append.mockResolvedValue(true);
  h.changePlan.mockResolvedValue(null);
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
});

describe('PlanLoading', () => {
  test('says which tab is loading', () => {
    expect(render(<PlanLoading tab="plan" />).container.textContent).toBe('Loading the plan…');
    expect(render(<PlanLoading tab="todos" />).container.textContent).toBe('Loading the todos…');
  });
});

describe('PhasesView', () => {
  test('the "…" button opens the plan menu on the button, and gives it the redraw', () => {
    const redraw = vi.fn();
    const state = stateOf(data());
    const view = render(<PhasesView project={project} state={state} redraw={redraw} />);
    const button = pick(view.container, '#plan-more');
    fireEvent.click(button);
    expect(h.menu).toHaveBeenCalledWith(project, state, button, redraw);
  });

  test('+ Phase opens the field of a new phase; Escape closes it; a refused one shows why and stays', async () => {
    const state = stateOf(data({ plan: planOf([phase('a', 'First')]) }));
    const redraw = vi.fn(() => {
      view.rerender(<PhasesView project={project} state={state} redraw={redraw} />);
    });
    const view = render(<PhasesView project={project} state={state} redraw={redraw} />);
    fireEvent.click(pick(view.container, '#plan-phase-add'));
    expect(state.adding).toBe('phase');
    const field = pickOf(view.container, 'input.ws-todo-input', HTMLInputElement);
    expect(field.placeholder).toBe('A new phase');
    field.value = 'Second';
    h.changePlan.mockResolvedValueOnce('Not now.');
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect(h.changePlan).toHaveBeenCalledWith(project, [{ op: 'add_phase', text: 'Second' }]);
    expect(h.alerts).toEqual(['Not now.']);
    expect(state.adding).toBe('phase');
    expect(field.disabled).toBe(false);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(state.adding).toBeNull();
    expect(view.container.querySelector('input.ws-todo-input')).toBeNull();
  });

  test('a saved phase closes the field and reads the plan again', async () => {
    const state = stateOf(data({ plan: planOf([phase('a', 'First')]) }), { adding: 'phase' });
    const view = render(<PhasesView project={project} state={state} redraw={() => undefined} />);
    const field = pickOf(view.container, 'input.ws-todo-input', HTMLInputElement);
    field.value = 'Second';
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect(state.adding).toBeNull();
    expect(h.reload).toHaveBeenCalledWith(project, state);
  });

  test('an empty plan with the field open shows only the field; a read only plan has no field even if asked', () => {
    const adding = render(<PhasesView project={project} state={stateOf(data(), { adding: 'phase' })} redraw={() => undefined} />);
    expect(adding.container.querySelector('.ws-phases .muted')).toBeNull();
    expect(adding.container.querySelector('input.ws-todo-input')).not.toBeNull();
    adding.unmount();
    const readOnly = render(<PhasesView project={project} state={stateOf(data({ store: 'files' }), { adding: 'phase' })} redraw={() => undefined} />);
    expect(readOnly.container.querySelector('input.ws-todo-input')).toBeNull();
  });

  test('a read error replaces the phases and the add button', () => {
    const view = render(<PhasesView project={project} state={stateOf(null, { error: 'Could not read the plan' })} redraw={() => undefined} />);
    expect(pick(view.container, '.ws-phases').textContent).toBe('Could not read the plan');
    expect(view.container.querySelector('#plan-phase-add')).toBeNull();
  });

  test('when every phase is done, the note says they are in the archive; a phase without an id is keyed by line', () => {
    const done = phase('d', 'Done', { archivedAt: '2026-01-01' });
    const view = render(<PhasesView project={project} state={stateOf(data({ plan: planOf([done], 1), archive: { phases: 1, phasesDone: 1, todos: 0, todosDone: 0 } }))} redraw={() => undefined} />);
    expect(pick(view.container, '.ws-phases').textContent).toBe('No active phase: what is done is in the archive.');
    const noId = render(<PhasesView project={project} state={stateOf(data({ plan: planOf([phase(undefined, 'Old style')]) }))} redraw={() => undefined} />);
    expect(pick(noId.container, '.stub-phase').textContent).toBe('Old style');
  });

  test('the archive foot: the count, the phases last one first, and Loading while only the count is there', () => {
    const older = phase('o', 'Older', { archivedAt: '2026-01-01' });
    const newer = phase('n', 'Newer', { archivedAt: '2026-02-01' });
    const state = stateOf(data({ plan: planOf([phase('a', 'Active'), older, newer]), archive: { phases: 2, phasesDone: 2, todos: 0, todosDone: 0 } }));
    const view = render(<PhasesView project={project} state={state} redraw={() => undefined} />);
    const archive = pick(view.container, '#plan-archive');
    expect(pick(archive, '.ws-phase-meta').textContent).toBe('2');
    expect([...archive.querySelectorAll('.stub-phase')].map((node) => node.textContent)).toEqual(['Newer', 'Older']);
    view.unmount();
    const bare = render(<PhasesView project={project} state={stateOf(data({ archive: { phases: 3, phasesDone: 3, todos: 0, todosDone: 0 } }))} redraw={() => undefined} />);
    expect(pick(bare.container, '#plan-archive').textContent).toContain('Loading the archive…');
    bare.unmount();
    const counts = render(<PhasesView project={project} state={stateOf({ ...data(), archive: { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 } })} redraw={() => undefined} />);
    expect(counts.container.querySelector('#plan-archive')).toBeNull();
  });

  test('the archive foot with phases that have no archive date still sorts', () => {
    const a = phase('a', 'A', { archivedAt: '2026-01-01' });
    const b = phase('b', 'B', { archivedAt: '2026-01-01' });
    const state = stateOf(data({ plan: planOf([a, b]), archive: { phases: 2, phasesDone: 2, todos: 0, todosDone: 0 } }));
    const view = render(<PhasesView project={project} state={state} redraw={() => undefined} />);
    expect(view.container.querySelectorAll('#plan-archive .stub-phase')).toHaveLength(2);
  });

  test('Show archived: ticking it keeps the choice, draws again and reads the archive when only its count is there; unticking does not read', () => {
    const redraw = vi.fn();
    const state = stateOf(data({ plan: planOf([phase('a', 'Active')]), archive: { phases: 2, phasesDone: 2, todos: 0, todosDone: 0 } }));
    localStorage.setItem('projects.showArchivedPhases', '0');
    const view = render(<PhasesView project={project} state={state} redraw={redraw} />);
    expect(view.container.querySelector('#plan-archive')).toBeNull();
    const box = pickOf(view.container, '#plan-show-archived', HTMLInputElement);
    fireEvent.click(box);
    expect(localStorage.getItem('projects.showArchivedPhases')).toBe('1');
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(h.reload).toHaveBeenCalledWith(project, state);
    fireEvent.click(box);
    expect(localStorage.getItem('projects.showArchivedPhases')).toBe('0');
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  test('Show archived does not read again when the archived phases are already there', () => {
    const state = stateOf(data({ plan: planOf([phase('a', 'Active'), phase('z', 'Zed', { archivedAt: '2026-01-01' })]), archive: { phases: 1, phasesDone: 1, todos: 0, todosDone: 0 } }));
    localStorage.setItem('projects.showArchivedPhases', '0');
    const view = render(<PhasesView project={project} state={state} redraw={() => undefined} />);
    fireEvent.click(pickOf(view.container, '#plan-show-archived', HTMLInputElement));
    expect(h.reload).not.toHaveBeenCalled();
  });
});

describe('TodosView', () => {
  test('the "…" button opens the plan menu; Add opens the field; Escape closes it', () => {
    const redraw = vi.fn();
    const state = stateOf(data({ todos: [] }));
    const view = render(<TodosView project={project} state={state} redraw={redraw} />);
    const more = pick(view.container, '#plan-todos-more');
    fireEvent.click(more);
    expect(h.menu).toHaveBeenCalledWith(project, state, more, redraw);
    fireEvent.click(pick(view.container, '#plan-todo-add'));
    const field = pickOf(view.container, 'input.ws-todo-input', HTMLInputElement);
    expect(field.placeholder).toBe('What needs doing?');
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(view.container.querySelector('input.ws-todo-input')).toBeNull();
  });

  test('a todo typed in is appended, the plan is read and the tab drawn again; a refused one lets the field be used again', async () => {
    const redraw = vi.fn();
    const view = render(<TodosView project={project} state={stateOf(data({ todos: [] }))} redraw={redraw} />);
    fireEvent.click(pick(view.container, '#plan-todo-add'));
    const field = pickOf(view.container, 'input.ws-todo-input', HTMLInputElement);
    field.value = 'Write docs';
    h.append.mockResolvedValueOnce(false);
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect(h.append).toHaveBeenCalledWith(project, 'Write docs');
    expect(h.load).not.toHaveBeenCalled();
    expect(field.disabled).toBe(false);
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect(h.load).toHaveBeenCalledWith(project);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test('a plan still in its files has no Add; no data counts as no todos', () => {
    const readOnly = render(<TodosView project={project} state={stateOf(data({ store: 'files', todos: [] }))} redraw={() => undefined} />);
    expect(readOnly.container.querySelector('#plan-todo-add')).toBeNull();
    readOnly.unmount();
    const none = render(<TodosView project={project} state={stateOf(null)} redraw={() => undefined} />);
    expect(pick(none.container, '#ws-plan-todos').textContent).toBe('Nothing open. Any session can add a todo, or add one here.');
  });

  test('the counts, the open ones listed, and Show done toggles the done ones', () => {
    const state = stateOf(data({ todos: [todo('1', 'Open one'), todo(undefined, 'Done one', { done: true }), todo('3', 'Archived', { done: true, archivedAt: '2026-01-01' })], archive: { phases: 0, phasesDone: 0, todos: 2, todosDone: 2 } }));
    const redraw = vi.fn(() => {
      view.rerender(<TodosView project={project} state={state} redraw={redraw} />);
    });
    const view = render(<TodosView project={project} state={state} redraw={redraw} />);
    expect(pick(view.container, '.ws-card-meta').textContent).toBe('1 open · 3 done');
    expect([...view.container.querySelectorAll('.stub-todo')].map((node) => node.textContent)).toEqual(['Open one']);
    const toggle = pick(view.container, '#plan-todo-done');
    expect(toggle.textContent).toBe('Show 3 done');
    fireEvent.click(toggle);
    expect(state.showDone).toBe(true);
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(h.reload).not.toHaveBeenCalled();
    expect([...view.container.querySelectorAll('.stub-todo')].map((node) => node.textContent)).toEqual(['Open one', 'Done one', 'Archived']);
    expect(pick(view.container, '#plan-todo-done').textContent).toBe('Hide done');
    fireEvent.click(pick(view.container, '#plan-todo-done'));
    expect(state.showDone).toBe(false);
  });

  test('Show done reads the archive when only its count is there', () => {
    const state = stateOf(data({ todos: [todo('1', 'Open one')], archive: { phases: 0, phasesDone: 0, todos: 4, todosDone: 4 } }));
    const view = render(<TodosView project={project} state={state} redraw={() => undefined} />);
    fireEvent.click(pick(view.container, '#plan-todo-done'));
    expect(h.reload).toHaveBeenCalledWith(project, state);
  });

  test('messages: everything done, nothing open, a read error; the open count alone has no done part', () => {
    const allDone = render(<TodosView project={project} state={stateOf(data({ todos: [todo('1', 'Done', { done: true })] }))} redraw={() => undefined} />);
    expect(pick(allDone.container, '#ws-plan-todos').textContent).toBe('Everything is done.');
    expect(pick(allDone.container, '.ws-card-meta').textContent).toBe(' · 1 done');
    allDone.unmount();
    const archivedOnly = render(<TodosView project={project} state={stateOf(data({ todos: [], archive: { phases: 0, phasesDone: 0, todos: 2, todosDone: 2 } }))} redraw={() => undefined} />);
    expect(pick(archivedOnly.container, '#ws-plan-todos').textContent).toBe('Everything is done.');
    archivedOnly.unmount();
    const failed = render(<TodosView project={project} state={stateOf(null, { error: 'Could not read the plan' })} redraw={() => undefined} />);
    expect(pick(failed.container, '#ws-plan-todos').textContent).toBe('Could not read the plan');
    failed.unmount();
    const open = render(<TodosView project={project} state={stateOf(data({ todos: [todo('1', 'A'), todo('2', 'B')] }))} redraw={() => undefined} />);
    expect(pick(open.container, '.ws-card-meta').textContent).toBe('2 open');
    expect(open.container.querySelector('#plan-todo-done')).toBeNull();
  });
});
