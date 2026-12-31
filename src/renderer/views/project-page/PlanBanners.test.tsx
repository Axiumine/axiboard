// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan tab's pieces for the plan kept in Axiboard's database, which is only phases, items and
// todos: the banners (a plan not moved yet with Retry, the sessions still writing the old files,
// the Undo of a deletion), the empty Plan tab (no plan text, no "Plan text" button) and moving an
// entry one place.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => ({ reload: 0, alerts: [] as unknown[] }));

vi.mock('./tabs-calls', () => ({
  own: {
    reloadPlanAndRender: () => {
      calls.reload += 1;
      return Promise.resolve();
    },
    loadProjectPlan: () => Promise.resolve(undefined),
  },
}));
vi.mock('./shell-page', () => ({ call: { sessionTitle: (session: { title: string }) => session.title, showContextMenu: () => undefined } }));
vi.mock('./tabs-page', () => ({ lexical: { sessionMap: () => new Map([['s1', { title: 'Fix the login' }]]) } }));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => {
    calls.alerts.push(message);
  },
  confirmOnTarget: () => true,
}));

import { PlanBanners } from './PlanBanners';
import { PhasesView } from './PlanTab';
import { moveOp } from './plan-actions';
import type { PlanData, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';
import { pick } from '../../../../testing/dom-query';
import type { WindowApi } from '../../../common/ipc/types';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha' });

type Methods = Partial<Pick<WindowApi, 'retryPlanMigration' | 'applyPlanOps'>>;

/** window.api with these methods; every call is kept in `seen`. */
function fakeApi({ retryPlanMigration, applyPlanOps }: Methods): { seen: Array<[string, unknown[]]> } {
  const seen: Array<[string, unknown[]]> = [];
  window.api = partly<typeof window.api>({
    ...(retryPlanMigration
      ? {
          retryPlanMigration: (...args: Parameters<typeof retryPlanMigration>) => {
            seen.push(['retryPlanMigration', args]);
            return retryPlanMigration(...args);
          },
        }
      : {}),
    ...(applyPlanOps
      ? {
          applyPlanOps: (...args: Parameters<typeof applyPlanOps>) => {
            seen.push(['applyPlanOps', args]);
            return applyPlanOps(...args);
          },
        }
      : {}),
  });
  return { seen };
}

function newState(data: Partial<PlanData> | null = null): PlanTabState {
  return {
    data: data ? { trackerPath: '/demo/alpha/plan-tracker.md', planPath: '/demo/alpha/plan.md', todosPath: '/demo/alpha/todos.md', ...data } : null,
    error: null,
    expanded: new Set(),
    showDone: false,
  };
}

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

beforeEach(() => {
  calls.reload = 0;
  calls.alerts = [];
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('Plan banners', () => {
  test('nothing to say: nothing drawn', () => {
    fakeApi({});
    const view = render(<PlanBanners project={project} state={newState({ store: 'db' })} tab="plan" redraw={() => undefined} />);
    expect(view.container.innerHTML).toBe('');
  });

  test('a plan not moved yet: the reason and Retry', async () => {
    const { seen } = fakeApi({ retryPlanMigration: () => Promise.resolve({ ok: true, backupDir: '/demo/alpha/.axiboard-backup/plan-files-2026-01-01' }) });
    const state = newState({ store: 'files', migrationError: 'The copy of todos.md did not match.' });
    const view = render(<PlanBanners project={project} state={state} tab="plan" redraw={() => undefined} />);
    expect(pick(view.container, '#plan-migrate-banner').textContent).toContain('The copy of todos.md did not match.');
    fireEvent.click(pick(view.container, '#plan-migrate-retry'));
    await flush();
    expect(seen).toEqual([['retryPlanMigration', ['p1']]]);
    expect(calls.reload).toBe(1);
    expect(calls.alerts).toEqual([]);
  });

  test('a plan still in its files with no phases does not offer + Phase, which it hides', () => {
    fakeApi({});
    const view = render(<PhasesView project={project} state={newState({ store: 'files', migrationError: 'x' })} redraw={() => undefined} />);
    expect(view.container.querySelector('#plan-phase-add')).toBeNull();
    expect(pick(view.container, '.ws-phases').textContent).toBe('No plan yet.');
  });

  test('the sessions that still write the old files are named, and the banner can be dismissed', () => {
    fakeApi({});
    const state = newState({ store: 'db' });
    state.writers = [
      { file: 'plan-tracker.md', sessionId: 's1' },
      { file: 'todos.md', sessionId: 'gone' },
    ];
    let draws = 0;
    const view = render(
      <PlanBanners
        project={project}
        state={state}
        tab="plan"
        redraw={() => {
          draws += 1;
        }}
      />,
    );
    const text = pick(view.container, '#plan-writers-banner').textContent;
    expect(text).toContain('Fix the login still writes plan-tracker.md.');
    expect(text).toContain('A session still writes todos.md.');
    fireEvent.click(pick(view.container, '#plan-writers-close'));
    expect(state.writers).toEqual([]);
    expect(draws).toBe(1);
  });

  test('Undo of a deletion restores it by id, on the tab it was made on only', async () => {
    const { seen } = fakeApi({ applyPlanOps: () => Promise.resolve({ ok: true, ids: {}, created: [] }) });
    const state = newState({ store: 'db' });
    state.undo = { id: 'e7', text: 'The screens', tab: 'plan' };
    const onTodos = render(<PlanBanners project={project} state={state} tab="todos" redraw={() => undefined} />);
    expect(onTodos.container.querySelector('#plan-undo-bar')).toBeNull();
    onTodos.unmount();
    const view = render(<PlanBanners project={project} state={state} tab="plan" redraw={() => undefined} />);
    expect(pick(view.container, '#plan-undo-bar').textContent).toContain('Deleted "The screens".');
    fireEvent.click(pick(view.container, '#plan-undo'));
    await flush();
    expect(seen).toEqual([['applyPlanOps', ['p1', [{ op: 'restore', id: 'e7' }]]]]);
    expect(state.undo).toBeNull();
    expect(calls.reload).toBe(1);
  });
});

describe('the Plan tab has no plan text', () => {
  test('no "Plan text" button on the card', () => {
    fakeApi({});
    const view = render(<PhasesView project={project} state={newState({ store: 'db' })} redraw={() => undefined} />);
    expect([...view.container.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Plan text');
    expect(pick(view.container, '.ws-card-title').textContent).toBe('Plan');
  });

  test('an empty plan says so, and what to do: ask a session, or + Phase', () => {
    fakeApi({});
    const view = render(<PhasesView project={project} state={newState({ store: 'db', hasPlan: false })} redraw={() => undefined} />);
    expect(pick(view.container, '.ws-phases').textContent).toBe('No plan yet. Ask a session for one: it adds the phases and their items into Axiboard, or add a phase with + Phase.');
    expect(view.container.querySelector('#plan-phase-add')).not.toBeNull();
  });

  test('a read-only empty plan only says "No plan yet."', () => {
    fakeApi({});
    const view = render(<PhasesView project={project} state={newState({ store: 'files', migrationError: 'x' })} redraw={() => undefined} />);
    expect(pick(view.container, '.ws-phases').textContent).toBe('No plan yet.');
    expect(view.container.querySelector('#plan-phase-add')).toBeNull();
  });
});

describe('moving an entry one place', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  test('up: after the one two places up, or first', () => {
    expect(moveOp(list, 2, -1)).toEqual({ op: 'move', id: 'c', after: 'a' });
    expect(moveOp(list, 1, -1)).toEqual({ op: 'move', id: 'b', after: null });
    expect(moveOp(list, 0, -1)).toBeNull();
  });
  test('down: after the next one, nothing at the end', () => {
    expect(moveOp(list, 0, 1)).toEqual({ op: 'move', id: 'a', after: 'b' });
    expect(moveOp(list, 2, 1)).toBeNull();
    expect(moveOp([{}], 0, 1)).toBeNull();
  });
});
