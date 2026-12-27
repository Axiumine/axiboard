// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phase asked for from elsewhere (wanted-phase.ts): the Plan tab opens with it unfolded, and its row takes it into sight.
// Run: npx vitest run src/renderer/views/project-page/wanted-phase.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { keepShowsArchived, planState, showsArchived } from './plan-model';
import type { ShellProject } from './shell-state';
import { takeWantedPhase, wantPhase } from './wanted-phase';

const api = { getProjectPlan: vi.fn() };
let projects = 0;
let project: ShellProject;

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  project = partly<ShellProject>({ id: `p${++projects}` });
  api.getProjectPlan.mockResolvedValue({ ok: true, plan: { phases: [{ id: 'one' }, { id: 'old', archivedAt: '2026-01-01T00:00:00Z' }] } });
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'api');
});

test('it is unfolded, also when the user had folded it, and one row takes it into sight, once', async () => {
  const state = planState(project);
  state.collapsed = new Set(['one', 'other']);
  const show = must(await wantPhase(project, 'one'));
  expect(api.getProjectPlan).toHaveBeenCalledWith(project.id, { archive: true });
  // Until it is said, nothing changes: another window may be the one that shows the tab.
  expect(state.expanded.has('one')).toBe(false);
  expect(takeWantedPhase(project.id, 'one')).toBe(false);
  show();
  expect([...state.expanded]).toEqual(['one']);
  expect([...state.collapsed]).toEqual(['other']);
  expect(takeWantedPhase(project.id, 'other')).toBe(false);
  expect(takeWantedPhase('another', 'one')).toBe(false);
  expect(takeWantedPhase(project.id, undefined)).toBe(false);
  expect([takeWantedPhase(project.id, 'one'), takeWantedPhase(project.id, 'one')]).toEqual([true, false]);
});

test.each([
  ['old', true],
  ['one', false],
])('the archive that was hidden is shown for a phase that is there (%s: %s)', async (id, isShown) => {
  keepShowsArchived(false);
  must(await wantPhase(project, id))();
  expect(showsArchived()).toBe(isShown);
});

test('one that is not in the plan any more is not looked for; a plan that cannot be read says why in its tab', async () => {
  expect(await wantPhase(project, 'gone')).toBeNull();
  for (const answer of [{ error: 'The database is locked.' }, null]) {
    api.getProjectPlan.mockResolvedValue(answer);
    must(await wantPhase(project, 'one'))();
    expect(planState(project).expanded.size).toBe(0);
  }
  api.getProjectPlan.mockResolvedValue({ ok: true, plan: null });
  expect(await wantPhase(project, 'one')).toBeNull();
});
