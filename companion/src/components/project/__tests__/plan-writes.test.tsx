// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { computer } from '@/overview/testing/fake-connection';
import { newScreen } from '@/overview/testing/screen';
import type { Phase, ProjectPlan } from '@/projects/model';
import { queryClient } from '@/remote/query';
import { PlanSection, type PlanPart } from '../PlanSection';

// How the Plan and Todos tabs change the plan: by the id of an entry where the computer takes changes by id, else by the
// number of its line, as an older computer does.

let screen: ReturnType<typeof newScreen>;

const phase: Phase = {
  id: 'ph',
  title: 'Phase one',
  line: 0,
  headingDone: false,
  items: [{ id: 'it', text: 'First item', line: 1, done: false }],
  ticked: 0,
  done: false,
};
const lone: Phase = { id: 'lone', title: 'A lone step', line: 2, headingDone: null, items: [], ticked: 0, done: false, single: true };
const data = {
  plan: { phases: [phase, lone], done: 0, total: 2, next: phase },
  todos: [{ id: 'td', text: 'Write docs', line: 0, done: false }],
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
} as unknown as ProjectPlan;

const draw = (part: PlanPart) =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <PlanSection projectId="p" data={data} part={part} onChanged={() => {}} onStart={() => {}} onReveal={() => {}} onDeleted={() => {}} />
    </QueryClientProvider>,
  );
/** Writes in the dialog that is open and submits it. */
async function write(text: string): Promise<void> {
  const [field] = screen.all(({ type }) => type === 'TextInput').slice(-1);
  if (!field) throw new Error('No field is open');
  await act(async () => {
    (field.props.onChangeText as (value: string) => void)(text);
  });
  const [again] = screen.all(({ type }) => type === 'TextInput').slice(-1);
  await act(async () => {
    (again?.props.onSubmitEditing as () => void)();
  });
}
type Fiber = { memoizedProps?: { onPress?: () => void } | null; return: Fiber | null };
/** Presses the box at that place: it has no name of its own. */
const tickBox = async (at: number) => {
  let fiber = screen.all(({ props }) => props.accessibilityRole === 'checkbox')[at]?.unstable_fiber as Fiber | null | undefined;
  while (fiber && !fiber.memoizedProps?.onPress) fiber = fiber.return;
  const press = fiber?.memoizedProps?.onPress;
  if (!press) throw new Error(`No box at ${at}`);
  await act(async () => {
    press();
  });
};
const writes = () => computer.asked.map(({ method, params }) => [method, ...params]);

beforeEach(() => {
  jest.useFakeTimers();
  computer.reset();
  queryClient.clear();
  const done = () => ({ ok: true });
  computer.answers({ 'apply-plan-ops': done, 'set-plan-item': done, 'edit-plan-item': done, 'append-plan-item': done });
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a computer that takes changes by id', () => {
  beforeEach(() => computer.offers('apply-plan-ops'));

  it('ticks a phase, its item, a step on its own and a todo by their ids', async () => {
    await draw('plan');
    await tickBox(0);
    await tickBox(1);
    await tickBox(2);
    await draw('todos');
    await tickBox(0);
    expect(writes()).toEqual([
      ['apply-plan-ops', 'p', [{ op: 'set_done', id: 'ph', done: true }]],
      ['apply-plan-ops', 'p', [{ op: 'set_done', id: 'it', done: true }]],
      ['apply-plan-ops', 'p', [{ op: 'set_done', id: 'lone', done: true }]],
      ['apply-plan-ops', 'p', [{ op: 'set_done', id: 'td', done: true }]],
    ]);
  });

  it('rewrites and adds a todo by id', async () => {
    await draw('todos');
    await screen.longPress('Write docs');
    await screen.tap('Edit…');
    await write('Write the guide');
    await screen.tap('Add a todo…');
    await write('Ship it');
    expect(writes()).toEqual([
      ['apply-plan-ops', 'p', [{ op: 'set_text', id: 'td', text: 'Write the guide' }]],
      ['apply-plan-ops', 'p', [{ op: 'add_todo', text: 'Ship it' }]],
    ]);
  });
});

describe('an older computer', () => {
  beforeEach(() => computer.offers());

  it('ticks, rewrites and adds by the line, with the text seen on it, and picks the phase of a new item itself', async () => {
    await draw('todos');
    await tickBox(0);
    await screen.longPress('Write docs');
    await screen.tap('Edit…');
    await write('Write the guide');
    await screen.tap('Add a todo…');
    await write('Ship it');
    await draw('plan');
    await screen.tap('Add to the plan…');
    await write('One more');
    expect(writes()).toEqual([
      ['set-plan-item', 'p', 'todos', 0, true, 'Write docs'],
      ['edit-plan-item', 'p', 'todos', 0, 'Write the guide', 'Write docs'],
      ['append-plan-item', 'p', 'todos', 'Ship it'],
      ['append-plan-item', 'p', 'plan', 'One more'],
    ]);
  });
});
