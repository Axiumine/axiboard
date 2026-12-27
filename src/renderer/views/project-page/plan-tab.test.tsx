// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan and Todos tabs' own functions: the first look (a loading note until main answers), the refetch that
// draws again only when what the tab shows moved and nothing is being typed, and the redraw after a tick.
import { act } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  selected: vi.fn(),
  tab: vi.fn(),
  editing: vi.fn(),
  planMeta: vi.fn<() => void>(),
  load: vi.fn(() => Promise.resolve()),
  signature: vi.fn(() => 'same'),
  planTabs: new Set(['plan', 'todos']),
  viewer: { current: null as HTMLElement | null },
}));

vi.mock('./PlanTab', () => ({
  PhasesView: ({ redraw }: { redraw: () => void }) => <button type="button" className="stub-phases" onClick={redraw}>{`phases ${useDraw()}`}</button>,
  TodosView: ({ redraw }: { redraw: () => void }) => <button type="button" className="stub-todos" onClick={redraw}>{`todos ${useDraw()}`}</button>,
  PlanLoading: ({ tab }: { tab: string }) => <div className="stub-loading">{`loading ${tab}`}</div>,
}));
vi.mock('./shell-page', () => ({
  call: { selectedProject: mocks.selected, projectTab: mocks.tab },
  state: { planTabs: () => mocks.planTabs },
}));
vi.mock('./shell-calls', () => ({ own: { editingInPage: mocks.editing, renderPlanMeta: mocks.planMeta } }));
vi.mock('./shell-state', () => ({ projectViewerEl: () => mocks.viewer.current }));
vi.mock('./tabs-calls', () => ({
  own: {
    planState: (project: { id: string }) => states.get(project.id),
    loadProjectPlan: mocks.load,
    planSignature: mocks.signature,
    renderPlanBody: (...args: Parameters<typeof renderPlanBody>) => renderPlanBody(...args),
    renderTodosBody: (...args: Parameters<typeof renderTodosBody>) => renderTodosBody(...args),
    reloadPlanAndRender: (...args: Parameters<typeof reloadPlanAndRender>) => reloadPlanAndRender(...args),
  },
}));

import { useDraw } from './draw';
import { reloadPlanAndRender, renderPhasesBody, renderPlanBody, renderPlanTab, renderTodosBody } from './plan-tab';
import type { PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha' });
const states = new Map<string, PlanTabState>();
let state: PlanTabState;
let body: HTMLElement;

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const text = (): string => body.textContent;
const withAnswer = (): PlanTabState => Object.assign(state, { data: { trackerPath: '/t', planPath: '/p', todosPath: '/d' } });

beforeEach(() => {
  for (const mock of [mocks.selected, mocks.tab, mocks.editing, mocks.planMeta, mocks.load, mocks.signature]) mock.mockClear();
  mocks.selected.mockReturnValue({ id: 'p1' });
  mocks.tab.mockReturnValue('plan');
  mocks.editing.mockReturnValue(false);
  mocks.signature.mockReturnValue('same');
  document.body.replaceChildren();
  const viewer = document.createElement('div');
  body = document.createElement('div');
  body.id = 'ws-body';
  viewer.append(body);
  document.body.append(viewer);
  mocks.viewer.current = viewer;
  state = { data: null, error: null, expanded: new Set(), showDone: false };
  states.set('p1', state);
});

describe('the first look and the refetch', () => {
  /** A tab that is drawn, then a refetch that would change what it shows (so only a guard keeps it as it was). */
  async function refetch(): Promise<string> {
    withAnswer();
    mocks.signature.mockReturnValueOnce('before').mockReturnValueOnce('moved');
    renderPlanTab(project, body, 'plan');
    const drawn = text();
    await flush();
    return drawn;
  }

  test('the first look at a project has a loading note, and an answer that is still missing draws the tab', async () => {
    renderPlanTab(project, body, 'plan');
    expect([text(), state.onPlanTab]).toEqual(['loading plan', true]);
    await flush();
    expect([text(), mocks.planMeta.mock.calls.length]).toEqual([expect.stringMatching(/^phases \d+$/) as string, 1]);
  });

  test('the Todos tab says it loads the todos, and draws them once there is an answer', async () => {
    mocks.tab.mockReturnValue('todos');
    renderPlanTab(project, body, 'todos');
    expect([text(), state.onPlanTab]).toEqual(['loading todos', false]);
    withAnswer();
    mocks.signature.mockReturnValueOnce('before').mockReturnValueOnce('after');
    renderPlanTab(project, body, 'todos');
    await flush();
    expect(text()).toMatch(/^todos \d+$/);
  });

  test('what is on screen stays when the refetch changed nothing, and the meta is drawn again', async () => {
    withAnswer();
    renderPlanTab(project, body, 'plan');
    const drawn = text();
    await flush();
    expect([text(), mocks.planMeta.mock.calls.length]).toEqual([drawn, 1]);
  });

  test('a refetch that changed what the tab shows draws it again', async () => {
    state.error = 'Could not read the plan';
    mocks.signature.mockReturnValueOnce('before').mockReturnValueOnce('after');
    renderPlanTab(project, body, 'plan');
    const drawn = text();
    await flush();
    expect(text()).not.toBe(drawn);
    expect(mocks.planMeta.mock.calls).toHaveLength(1);
  });

  test.each([
    [
      'another project',
      () => {
        mocks.selected.mockReturnValueOnce({ id: 'p2' });
      },
    ],
    [
      'another tab',
      () => {
        mocks.tab.mockReturnValueOnce('files');
      },
    ],
    [
      'a body that left the page',
      () => {
        mocks.viewer.current = document.createElement('div');
      },
    ],
    [
      'a field that is open',
      () => {
        mocks.editing.mockReturnValueOnce(true);
      },
    ],
  ])('it draws nothing when the user went to %s', async (_what, guard) => {
    guard();
    const drawn = await refetch();
    expect([text(), mocks.planMeta.mock.calls.length]).toEqual([drawn, 0]);
  });
});

describe('the bodies of the tabs', () => {
  test('renderPlanBody draws the phases, or the todos for the Todos tab', () => {
    renderPlanBody(project, body, state, 'plan');
    expect(text()).toMatch(/^phases \d+$/);
    renderPlanBody(project, body, state, 'todos');
    expect(text()).toMatch(/^todos \d+$/);
  });

  test('a view draws its tab again in place through its redraw', () => {
    for (const [draw, selector] of [
      [renderPhasesBody, '.stub-phases'],
      [renderTodosBody, '.stub-todos'],
    ] as const) {
      draw(project, body, state);
      const view = body.querySelector<HTMLElement>(selector);
      const drawn = text();
      view?.click();
      expect(body.querySelector(selector)).toBe(view);
      expect(text()).not.toBe(drawn);
    }
  });
});

describe('reloadPlanAndRender', () => {
  test('reads the plan, then draws the tab on screen and its meta', async () => {
    await reloadPlanAndRender(project, state);
    expect([mocks.load.mock.calls.length, text(), mocks.planMeta.mock.calls.length]).toEqual([1, expect.stringMatching(/^phases \d+$/) as string, 1]);
  });

  test('draws nothing when the page has no body, another project or a tab that does not show the plan', async () => {
    mocks.selected.mockReturnValueOnce({ id: 'p2' });
    await reloadPlanAndRender(project, state);
    mocks.tab.mockReturnValueOnce('files');
    await reloadPlanAndRender(project, state);
    body.id = 'other';
    await reloadPlanAndRender(project, state);
    mocks.viewer.current = null;
    await reloadPlanAndRender(project, state);
    expect([mocks.load.mock.calls.length, text(), mocks.planMeta.mock.calls.length]).toEqual([4, '', 0]);
  });
});
