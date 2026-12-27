// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, jest, test } from '@jest/globals';

import { phaseItemPrompt, phasePrompt, todoPrompt, type Phase, type PlanItem, type ProjectPlan } from '../model';
import { hasArchive, phaseKey, shelvesOf, showsArchived, keepShowsArchived } from '../plan';

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs,
  savePrefs: (patch: Record<string, unknown>) => {
    Object.assign(mockPrefs, patch);
  },
}));

const phase = (id: string, extra: Partial<Phase> = {}): Phase => ({ id, title: id, line: 0, headingDone: null, items: [], ticked: 0, done: false, archivedAt: null, ...extra });
const todo = (text: string, extra: Partial<PlanItem> = {}): PlanItem => ({ id: text, text, line: 0, done: false, archivedAt: null, ...extra });
const plan = (phases: Phase[], todos: PlanItem[], extra: Partial<ProjectPlan> = {}): ProjectPlan => ({
  plan: { phases, done: 0, total: phases.length, next: null },
  todos,
  planPath: '/r/plan.md',
  trackerPath: '/r/plan-tracker.md',
  todosPath: '/r/todos.md',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
  ...extra,
});

test('the active phases keep their order, and the archived ones come the last archived first', () => {
  const data = plan(
    [phase('old', { done: true, archivedAt: '2026-01-01T00:00:00.000Z' }), phase('a'), phase('moved 1', { done: true, archivedAt: '2026-02-01T00:00:00.000Z' }), phase('moved 2', { done: true, archivedAt: '2026-02-01T00:00:00.000Z' }), phase('b')],
    [todo('made', { done: true, archivedAt: '2026-01-01T00:00:00.000Z' }), todo('to make')],
  );
  const shelves = shelvesOf(data);
  expect(shelves.phases.map((p) => p.id)).toEqual(['a', 'b']);
  expect(shelves.archived.map((p) => p.id)).toEqual(['moved 2', 'moved 1', 'old']);
  expect([shelves.todos.map((t) => t.text), shelves.doneTodos.map((t) => t.text)]).toEqual([['to make'], ['made']]);
});

test('a computer from before the archive: every phase is in the plan, done todos are still apart', () => {
  const data = plan([{ title: 'One', line: 3, headingDone: true, items: [], ticked: 0, done: true }], [{ text: 'made', line: 1, done: true }]);
  expect(hasArchive(data)).toBe(false);
  expect([shelvesOf(data).phases.length, shelvesOf(data).archived.length, shelvesOf(data).doneTodos.length]).toEqual([1, 0, 1]);
  expect(hasArchive({ ...data, archive: { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 } })).toBe(true);
  // A phase is known by its id; by its line on a computer that gives none.
  expect([phaseKey(phase('x')), phaseKey(data.plan.phases[0])]).toEqual(['x', '3']);
});

test('the archived phases are shown until that is turned off, and the choice is kept', () => {
  expect(showsArchived()).toBe(true);
  keepShowsArchived(false);
  expect([showsArchived(), mockPrefs]).toEqual([false, { planShowArchived: false }]);
  keepShowsArchived(true);
  expect(showsArchived()).toBe(true);
});

test("with the plan in the computer's database the prompts name the plan's tools and the ids, not the files", () => {
  const data = plan([], []);
  const api = phase('p2', {
    title: 'Phase 2: API',
    items: [
      { id: 'i1', line: 5, text: 'Routes', done: true },
      { id: 'i2', line: 6, text: 'Auth', done: false },
    ],
  });
  expect(phasePrompt(data, api)).toBe(
    ['Work on this phase of the project\'s plan: "Phase 2: API" (id p2). Axiboard keeps the plan: read it with read_plan.', '', 'Open items:', '- Auth (id i2)', '', 'When an item is finished, tick it with update_plan (set_done). Tick the phase itself once the whole phase is done.'].join('\n'),
  );
  expect(phaseItemPrompt(data, api, api.items[1])).toBe('Work on this item from phase "Phase 2: API" of the project\'s plan (id i2). Axiboard keeps the plan: read it with read_plan.\n\nAuth\n\nWhen it is done, tick it with update_plan (set_done).');
  expect(todoPrompt(data, todo('t9', { text: 'Write docs' }))).toBe('Work on this todo of the project (id Write docs). Axiboard keeps the todos: read them with read_plan.\n\nWrite docs\n\nWhen it is done, tick it with update_plan (set_done).'.replace('id Write docs', 'id t9'));
});
