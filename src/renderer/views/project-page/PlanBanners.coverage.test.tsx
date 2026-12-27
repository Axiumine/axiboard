// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan tab's banners, the paths PlanBanners.test.tsx leaves: the failed move with no reason or a refusal or an exception on
// Retry, the Undo bar dismissed, the notice and its dismissal, a writer the page has no session map for.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const h = vi.hoisted(() => ({
  reload: 0,
  alerts: [] as unknown[],
  sessions: undefined as undefined | Map<string, { title: string }>,
}));

vi.mock('./tabs-calls', () => ({
  own: {
    reloadPlanAndRender: () => {
      h.reload += 1;
      return Promise.resolve();
    },
  },
}));
vi.mock('./shell-page', () => ({ call: { sessionTitle: (session: { title: string }) => session.title } }));
vi.mock('./tabs-page', () => ({ lexical: { sessionMap: () => h.sessions } }));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('./plan-actions', () => ({ undoDelete: () => Promise.resolve() }));

import { pick } from '../../../../testing/dom-query';
import { PlanBanners } from './PlanBanners';
import type { PlanData, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha' });
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

let api: { retryPlanMigration: Mock };

function newState(data: Partial<PlanData> | null, extra: Partial<PlanTabState> = {}): PlanTabState {
  return {
    data: data ? { trackerPath: '/demo/plan-tracker.md', planPath: '/demo/plan.md', todosPath: '/demo/todos.md', ...data } : null,
    error: null,
    expanded: new Set(),
    showDone: false,
    ...extra,
  };
}

beforeEach(() => {
  h.reload = 0;
  h.alerts = [];
  h.sessions = new Map([['s1', { title: 'Fix the login' }]]);
  api = { retryPlanMigration: vi.fn() };
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('a plan that could not be moved', () => {
  test('without a reason the banner has only its sentence; a refused Retry shows the reason and reloads', async () => {
    api.retryPlanMigration.mockResolvedValue({ ok: false, error: 'The copy did not match.' });
    const view = render(<PlanBanners project={project} state={newState({ store: 'files' })} tab="plan" redraw={() => undefined} />);
    expect(pick(view.container, '.ws-plan-banner-text').textContent.endsWith('read only.')).toBe(true);
    fireEvent.click(pick(view.container, '#plan-migrate-retry'));
    await flush();
    expect(h.alerts).toEqual(['The copy did not match.']);
    expect(h.reload).toBe(1);
  });

  test('a Retry that fails with no reason says the plan could not be moved', async () => {
    api.retryPlanMigration.mockResolvedValue(null);
    const view = render(<PlanBanners project={project} state={newState({ store: 'files' })} tab="plan" redraw={() => undefined} />);
    fireEvent.click(pick(view.container, '#plan-migrate-retry'));
    await flush();
    expect(h.alerts).toEqual(['The plan could not be moved']);
  });

  test('a Retry that throws shows the error and reloads', async () => {
    api.retryPlanMigration.mockRejectedValue(new Error('The database is locked.'));
    const view = render(<PlanBanners project={project} state={newState({ store: 'files', migrationError: 'x' })} tab="todos" redraw={() => undefined} />);
    fireEvent.click(pick(view.container, '#plan-migrate-retry'));
    await flush();
    expect(h.alerts).toEqual(['The database is locked.']);
    expect(h.reload).toBe(1);
  });
});

describe('the other banners', () => {
  test('a writer with no session id, or with no session map, is "A session"', () => {
    h.sessions = undefined;
    const state = newState(
      { store: 'db' },
      {
        writers: [
          { file: 'plan.md', sessionId: null },
          { file: 'todos.md', sessionId: 's1' },
        ],
      },
    );
    const view = render(<PlanBanners project={project} state={state} tab="plan" redraw={() => undefined} />);
    expect(pick(view.container, '#plan-writers-banner').textContent).toContain('A session still writes plan.md. A session still writes todos.md.');
  });

  test('the Undo bar is dismissed with its ×, and draws the page again', () => {
    const state = newState({ store: 'db' }, { undo: { id: 'e7', text: 'The screens', tab: 'plan' } });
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
    fireEvent.click(pick(view.container, '#plan-undo-close'));
    expect(state.undo).toBeNull();
    expect(draws).toBe(1);
  });

  test('a notice shows alone, with no plan data, and goes away on its ×', () => {
    const state = newState(null, { notice: 'Exported to plan.md.' });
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
    expect(pick(view.container, '#plan-notice').textContent).toContain('Exported to plan.md.');
    fireEvent.click(pick(view.container, '#plan-notice-close'));
    expect(state.notice).toBeNull();
    expect(draws).toBe(1);
  });
});
