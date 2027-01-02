// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { computer } from '@/overview/testing/fake-connection';
import { projectOf } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import type { Phase, ProjectPlan } from '@/projects/model';
import { queryClient } from '@/remote/query';
import type { PlanPart } from '../PlanSection';
import { PlanTab } from '../tabs/PlanTab';

// What the menus of the Plan and Todos tabs do besides a tick: a phase and an item added where the user says, a move of one
// place, and a deletion the bar at the foot takes back.

let screen: ReturnType<typeof newScreen>;

const phase = (id: string, items: string[], more: Partial<Phase> = {}): Phase => ({
  id,
  title: `Phase ${id}`,
  line: 0,
  headingDone: null,
  items: items.map((item) => ({ id: item, text: `Item ${item}`, line: 0, done: false })),
  ticked: 0,
  done: false,
  single: items.length === 0,
  ...more,
});
const first = phase('a', ['a1', 'a2', 'a3']);
const planOf = (phases: Phase[], more: object = {}) =>
  ({
    plan: { phases, done: 0, total: phases.length, next: phases[0] ?? null },
    todos: ['t1', 't2'].map((id) => ({ id, text: `Todo ${id}`, line: 0, done: false })),
    hasPlan: phases.length > 0,
    hasTracker: phases.length > 0,
    hasTodos: true,
    store: 'db',
    archive: { phases: 1, phasesDone: 1, todos: 0, todosDone: 0 },
    ...more,
  }) as unknown as ProjectPlan;
const data = planOf([first, phase('b', []), phase('old', ['o1', 'o2'], { done: true, archivedAt: '2026-01-01T00:00:00.000Z' })]);

const onChanged = jest.fn();
const draw = (part: PlanPart, plan: ProjectPlan = data, id = 'p') =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <PlanTab key={part} project={{ ...projectOf(), id }} part={part} plan={plan} loading={false} onChanged={onChanged} onRefresh={() => {}} />
    </QueryClientProvider>,
  );
/** Writes in the dialog that is open and submits it. */
async function write(text: string): Promise<void> {
  for (const [name, given] of [['onChangeText', text], ['onSubmitEditing']] as const) {
    const field = screen.all(({ type }) => type === 'TextInput').at(-1);
    if (!field) throw new Error('No field is open');
    await act(async () => {
      (field.props[name] as (value?: string) => void)(given);
    });
  }
}
const pick = async (row: string, choice: string) => {
  await screen.longPress(row);
  await screen.tap(choice);
};
const changes = () => computer.callsOf('apply-plan-ops');

beforeEach(() => {
  jest.useFakeTimers();
  computer.reset();
  queryClient.clear();
  onChanged.mockClear();
  computer.offers('apply-plan-ops');
  computer.answers({ 'apply-plan-ops': () => ({ ok: true }), 'append-plan-item': () => ({ ok: true }) });
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('adding', () => {
  it('adds a phase, and an item to the phase it is under', async () => {
    await draw('plan');
    await screen.tap('Add a phase…');
    await write('Ship');
    await screen.tap('Add an item…');
    await write('Write the notes');
    expect(changes()).toEqual([
      ['p', [{ op: 'add_phase', text: 'Ship' }]],
      ['p', [{ op: 'add_item', phase: 'a', text: 'Write the notes' }]],
    ]);
  });

  it('adds an item from the menu of a phase, which is open from then on', async () => {
    await draw('plan');
    await screen.longPress('Phase b');
    // After the row of the phase that is open.
    await screen.tap('Add an item…', 1);
    expect(screen.has('New item in “Phase b”')).toBe(true);
    await write('Its first');
    expect(changes()).toEqual([['p', [{ op: 'add_item', phase: 'b', text: 'Its first' }]]]);
    await draw('plan', planOf([first, phase('b', ['b1'])]));
    expect(screen.has('Item b1')).toBe(true);
  });

  it('leaves the archived phases as they are', async () => {
    await draw('plan');
    await screen.tap('Phase old');
    expect(screen.texts().filter((text) => text === 'Add an item…')).toHaveLength(1);
    await screen.longPress('Phase old');
    for (const choice of ['Move up', 'Move down']) expect(screen.has(choice)).toBe(false);
    for (const choice of ['Rename…', 'Unarchive', 'Delete the phase']) expect(screen.has(choice)).toBe(true);
  });

  it('asks for the first phase of an empty plan', async () => {
    await draw('plan', planOf([]));
    expect(screen.has('No plan yet. Ask a session for one, or add the first phase.')).toBe(true);
    expect(screen.has('Add a phase…')).toBe(true);
  });
});

describe('moving', () => {
  it('moves a phase, an item and a todo one place, never past the ends', async () => {
    await draw('plan');
    await screen.longPress('Phase a');
    expect(screen.can('Move up')).toBe(false);
    await screen.tap('Move down');
    await screen.tap('Cancel');
    await pick('Item a3', 'Move up');
    expect(screen.can('Move down')).toBe(false);
    await draw('todos');
    await pick('Todo t2', 'Move up');
    expect(changes()).toEqual([
      ['p', [{ op: 'move', id: 'a', after: 'b' }]],
      ['p', [{ op: 'move', id: 'a3', after: 'a1' }]],
      ['p', [{ op: 'move', id: 't2', after: null }]],
    ]);
  });

  it('keeps the menu open, and the next move starts from where the entry is now', async () => {
    await draw('todos');
    await pick('Todo t1', 'Move down');
    const todos = [...data.todos].reverse();
    await draw('todos', { ...data, todos });
    expect(screen.can('Move down')).toBe(false);
    await screen.tap('Move up');
    expect(changes().at(-1)).toEqual(['p', [{ op: 'move', id: 't1', after: null }]]);
  });
});

describe('renaming', () => {
  it('renames a phase that has items', async () => {
    await draw('plan');
    await pick('Phase a', 'Rename…');
    await write('Groundwork');
    expect(changes()).toEqual([['p', [{ op: 'set_text', id: 'a', text: 'Groundwork' }]]]);
  });
});

describe('deleting', () => {
  it('brings back what was deleted last', async () => {
    await draw('plan');
    await pick('Phase a', 'Delete the phase');
    expect(screen.has('Deleted “Phase a”.')).toBe(true);
    await pick('Item a1', 'Delete');
    expect(screen.has('Deleted “Phase a”.')).toBe(false);
    onChanged.mockClear();
    await screen.tap('Undo');
    expect(changes()).toEqual([
      ['p', [{ op: 'delete', id: 'a' }]],
      ['p', [{ op: 'delete', id: 'a1' }]],
      ['p', [{ op: 'restore', id: 'a1' }]],
    ]);
    expect(screen.has('Undo')).toBe(false);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('has the bar until it is dismissed, in the project it was made in', async () => {
    await draw('todos');
    await pick('Todo t1', 'Delete');
    await draw('todos', data, 'q');
    expect(screen.has('Undo')).toBe(false);
    await draw('todos');
    await screen.tap('Dismiss');
    expect(screen.has('Undo')).toBe(false);
    expect(changes()).toHaveLength(1);
  });

  it('has nothing to take back when the computer refused', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    computer.answers({ 'apply-plan-ops': () => ({ error: 'The plan is busy' }) });
    await draw('todos');
    await pick('Todo t1', 'Delete');
    expect(alert).toHaveBeenCalledWith('That did not work', 'The plan is busy');
    expect(screen.has('Undo')).toBe(false);
  });

  it('keeps the bar when the computer could not bring it back', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await draw('todos');
    await pick('Todo t1', 'Delete');
    computer.answers({ 'apply-plan-ops': () => ({ error: 'The plan is busy' }) });
    await screen.tap('Undo');
    expect(alert).toHaveBeenCalledWith('That did not work', 'The plan is busy');
    expect(screen.has('Undo')).toBe(true);
  });
});

describe('a computer that takes no change by id, and a plan that is still in its files', () => {
  it('has none of it', async () => {
    computer.offers();
    await draw('plan');
    expect(screen.has('Add to the plan…')).toBe(true);
    for (const row of ['Add a phase…', 'Add an item…']) expect(screen.has(row)).toBe(false);
    await screen.longPress('Item a1');
    expect(screen.has('Edit…')).toBe(true);
    for (const choice of ['Move up', 'Delete']) expect(screen.has(choice)).toBe(false);
    await act(async () => computer.offers('apply-plan-ops'));
    await draw('plan', planOf([{ ...first, id: undefined, items: [] }], { store: 'files' }));
    expect(screen.has('Add a phase…')).toBe(false);
  });
});
