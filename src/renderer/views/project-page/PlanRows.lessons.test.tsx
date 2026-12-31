// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Draw the lessons…" in the menu of a phase: of one that is done or archived, in a window that can ask an agent.
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import { answerOf, item, phase } from './PlanRows.scenarios';

interface Row {
  label?: string;
  onClick?: () => void;
}
const mocks = vi.hoisted(() => ({ canLearn: true, open: vi.fn(), menu: vi.fn<(rows: Row[]) => void>() }));
vi.mock('../agent-profiles/learn-dialog', () => ({ canLearn: () => mocks.canLearn, openLearnDialog: mocks.open }));
vi.mock('./tabs-calls', () => ({ own: { phasePrompt: () => '', linkedSessions: () => [], linksFor: () => [] } }));
vi.mock('./shell-page', () => ({ call: { showContextMenu: mocks.menu, sessionTitle: () => '' } }));
vi.mock('./tabs-page', () => ({ more: {}, lexical: {} }));

import { PhaseRow } from './PlanRows';
import type { PlanPhase, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';

const project = partly<ShellProject>({ id: 'p1', name: 'Fernwood Shop', root: '/demo/shop' });

/** The rows of the "…" menu of `entry`. */
function menuOf(entry: PlanPhase): Row[] {
  const data = answerOf([entry]);
  const state: PlanTabState = { data, error: null, expanded: new Set(), showDone: true };
  const view = render(<PhaseRow project={project} state={state} data={data} phase={entry} />);
  mocks.menu.mockClear();
  const more = view.container.querySelector('.ws-phase-more');
  if (more) fireEvent.click(more);
  return mocks.menu.mock.calls.at(-1)?.[0] ?? [];
}
const lessons = (entry: PlanPhase): Row | undefined => menuOf(entry).find((row) => row.label === 'Draw the lessons…');

afterEach(() => {
  cleanup();
  mocks.canLearn = true;
  mocks.open.mockClear();
});

describe('the lessons of a phase', () => {
  const items = [item('i1', 'go', { done: true })];

  test('a done phase, and an archived one, offer to draw them', () => {
    lessons(phase('ph1', 'Checkout', items, { done: true }))?.onClick?.();
    expect(mocks.open).toHaveBeenCalledWith({ mode: 'lessons', projectId: 'p1', phaseId: 'ph1', phaseTitle: 'Checkout' });
    expect(lessons(phase('ph2', 'Old', items, { archivedAt: '2026-01-05' }))).toBeDefined();
  });

  test('not an open phase, one of a plan without ids (which has no menu), or in a window that cannot ask', () => {
    expect(lessons(phase('ph1', 'Open', items))).toBeUndefined();
    expect(lessons(phase(undefined, 'No id', items, { done: true }))).toBeUndefined();
    mocks.canLearn = false;
    expect(lessons(phase('ph1', 'Done', items, { done: true }))).toBeUndefined();
  });
});
