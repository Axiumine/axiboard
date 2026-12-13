// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan tab's pieces for the plan kept in Axiboard's database: the Plan text view (save from
// the revision it read, a text saved by someone else meanwhile is never overwritten: Keep mine,
// Take theirs) and the banners (a plan not moved yet with Retry, a plan.md a session wrote after
// the move, the sessions still writing the old files, the Undo of a deletion).
import { act, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => ({ reload: 0, alerts: [] as unknown[] }));

vi.mock('./tabs-calls', () => ({
  own: {
    reloadPlanAndRender: async () => { calls.reload += 1; },
    loadProjectPlan: async () => undefined,
  },
}));
vi.mock('./shell-page', () => ({ call: { sessionTitle: (session: { title: string }) => session.title, showContextMenu: () => undefined } }));
vi.mock('./tabs-page', () => ({ lexical: { sessionMap: () => new Map([['s1', { title: 'Fix the login' }]]) } }));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => { calls.alerts.push(message); },
  confirmOnTarget: () => true,
}));

import { PlanTextView, openPlanText } from './PlanText';
import { PlanBanners } from './PlanBanners';
import { PhasesView } from './PlanTab';
import { moveOp } from './plan-actions';
import type { PlanData, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';

const project = { id: 'p1', name: 'Alpha', root: '/demo/alpha' } as unknown as ShellProject;

type Api = Record<string, (...args: unknown[]) => unknown>;

/** window.api with these methods; every call is kept in `seen`. */
function fakeApi(methods: Api): { seen: Array<[string, unknown[]]> } {
  const seen: Array<[string, unknown[]]> = [];
  const api: Api = {};
  for (const [name, fn] of Object.entries(methods)) api[name] = (...args: unknown[]) => { seen.push([name, args]); return fn(...args); };
  (window as unknown as { api: Api }).api = api;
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

/** Draws `view` again whenever it asks (the redraw the tab gives). */
function Redrawn({ view }: { view: (redraw: () => void) => ReactElement }): ReactElement {
  const [, setDraws] = useState(0);
  return view(() => setDraws(n => n + 1));
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => { calls.reload = 0; calls.alerts = []; });
afterEach(() => { delete (window as unknown as { api?: Api }).api; });

describe('Plan text', () => {
  test('saves from the revision it read; a text saved meanwhile is kept apart, and Keep mine saves on the new revision', async () => {
    let revision = 1;
    let saved = '# Plan\n\nBuild it.\n';
    const { seen } = fakeApi({
      getPlanText: () => Promise.resolve({ ok: true, body: saved, revision, readOnly: false, straggler: null }),
      savePlanText: (_id, body, base) => {
        if (base !== revision) return Promise.resolve({ conflict: true, revision, body: saved });
        saved = String(body);
        revision += 1;
        return Promise.resolve({ ok: true, revision });
      },
    });
    const state = newState({ store: 'db' });
    await openPlanText(project, state, () => undefined);
    expect(state.view).toBe('text');
    const view = render(<Redrawn view={redraw => <PlanTextView project={project} state={state} redraw={redraw} />} />);
    const area = () => view.container.querySelector('textarea') as HTMLTextAreaElement;
    expect(area().value).toBe('# Plan\n\nBuild it.\n');

    fireEvent.change(area(), { target: { value: '# Plan\n\nBuild and test it.\n' } });
    fireEvent.click(view.container.querySelector('#plan-text-save')!);
    await flush();
    expect(seen.at(-1)).toEqual(['savePlanText', ['p1', '# Plan\n\nBuild and test it.\n', 1]]);
    expect(saved).toBe('# Plan\n\nBuild and test it.\n');
    expect(view.container.querySelector('#plan-text-status')!.textContent).toBe('Saved');

    // A session saves the text meanwhile: mine does not overwrite it.
    saved = '# Plan\n\nA session rewrote it.\n';
    revision += 1;
    fireEvent.change(area(), { target: { value: '# Plan\n\nMine.\n' } });
    fireEvent.click(view.container.querySelector('#plan-text-save')!);
    await flush();
    expect(saved).toBe('# Plan\n\nA session rewrote it.\n');
    expect(view.container.querySelector('#plan-text-conflict')).not.toBeNull();
    expect([...view.container.querySelectorAll('.ws-plan-side')].map(el => el.textContent)).toEqual(['# Plan\n\nA session rewrote it.\n', '# Plan\n\nMine.\n']);

    fireEvent.click(view.container.querySelector('#plan-conflict-mine')!);
    await flush();
    expect(seen.at(-1)).toEqual(['savePlanText', ['p1', '# Plan\n\nMine.\n', 3]]);
    expect(saved).toBe('# Plan\n\nMine.\n');
    expect(view.container.querySelector('#plan-text-conflict')).toBeNull();
    expect(area().value).toBe('# Plan\n\nMine.\n');
  });

  test('Take theirs puts the saved text in the editor and saves nothing', async () => {
    const { seen } = fakeApi({
      getPlanText: () => Promise.resolve({ ok: true, body: 'old', revision: 1, readOnly: false, straggler: null }),
      savePlanText: () => Promise.resolve({ conflict: true, revision: 5, body: 'theirs' }),
    });
    const state = newState({ store: 'db' });
    await openPlanText(project, state, () => undefined);
    const view = render(<Redrawn view={redraw => <PlanTextView project={project} state={state} redraw={redraw} />} />);
    fireEvent.change(view.container.querySelector('textarea')!, { target: { value: 'mine' } });
    fireEvent.click(view.container.querySelector('#plan-text-save')!);
    await flush();
    fireEvent.click(view.container.querySelector('#plan-conflict-theirs')!);
    await flush();
    expect((view.container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('theirs');
    expect(state.text?.revision).toBe(5);
    expect(seen.filter(([name]) => name === 'savePlanText')).toHaveLength(1);
  });

  test('a plan not moved yet opens read only, without Save', async () => {
    fakeApi({ getPlanText: () => Promise.resolve({ ok: true, body: 'from plan.md', revision: 0, readOnly: true, straggler: null }) });
    const state = newState({ store: 'files' });
    await openPlanText(project, state, () => undefined);
    const view = render(<Redrawn view={redraw => <PlanTextView project={project} state={state} redraw={redraw} />} />);
    expect(view.container.querySelector('#plan-text-save')).toBeNull();
    expect((view.container.querySelector('textarea') as HTMLTextAreaElement).readOnly).toBe(true);
    expect(view.container.querySelector('#plan-text-status')!.textContent).toBe('read only');
  });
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
    expect(view.container.querySelector('#plan-migrate-banner')!.textContent).toContain('The copy of todos.md did not match.');
    fireEvent.click(view.container.querySelector('#plan-migrate-retry')!);
    await flush();
    expect(seen).toEqual([['retryPlanMigration', ['p1']]]);
    expect(calls.reload).toBe(1);
    expect(calls.alerts).toEqual([]);
  });

  test('a plan still in its files with no phases does not offer + Phase, which it hides', () => {
    fakeApi({});
    const written = render(<PhasesView project={project} state={newState({ store: 'files', migrationError: 'x', hasPlan: true })} redraw={() => undefined} />);
    expect(written.container.querySelector('#plan-phase-add')).toBeNull();
    expect(written.container.querySelector('.ws-phases')!.textContent).toBe('The plan is written, but it has no phases yet.');
    written.unmount();
    const none = render(<PhasesView project={project} state={newState({ store: 'files', migrationError: 'x', hasPlan: false })} redraw={() => undefined} />);
    expect(none.container.querySelector('.ws-phases')!.textContent).toBe('No plan yet.');
  });

  test('a plan.md written after the move: Use it and Discard', async () => {
    const { seen } = fakeApi({ resolvePlanStraggler: () => Promise.resolve({ ok: true }) });
    const state = newState({ store: 'db', straggler: { file: 'plan.md', at: '2026-01-01T00:00:00.000Z' } });
    const view = render(<PlanBanners project={project} state={state} tab="plan" redraw={() => undefined} />);
    expect(view.container.querySelector('#plan-straggler-banner')!.textContent).toContain('A session wrote plan.md after the plan moved into Axiboard');
    fireEvent.click(view.container.querySelector('#plan-straggler-use')!);
    await flush();
    fireEvent.click(view.container.querySelector('#plan-straggler-discard')!);
    await flush();
    expect(seen).toEqual([['resolvePlanStraggler', ['p1', 'use']], ['resolvePlanStraggler', ['p1', 'discard']]]);
  });

  test('the sessions that still write the old files are named, and the banner can be dismissed', () => {
    fakeApi({});
    const state = newState({ store: 'db' });
    state.writers = [{ file: 'plan-tracker.md', sessionId: 's1' }, { file: 'todos.md', sessionId: 'gone' }];
    let draws = 0;
    const view = render(<PlanBanners project={project} state={state} tab="plan" redraw={() => { draws += 1; }} />);
    const text = view.container.querySelector('#plan-writers-banner')!.textContent;
    expect(text).toContain('Fix the login still writes plan-tracker.md.');
    expect(text).toContain('A session still writes todos.md.');
    fireEvent.click(view.container.querySelector('#plan-writers-close')!);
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
    expect(view.container.querySelector('#plan-undo-bar')!.textContent).toContain('Deleted "The screens".');
    fireEvent.click(view.container.querySelector('#plan-undo')!);
    await flush();
    expect(seen).toEqual([['applyPlanOps', ['p1', [{ op: 'restore', id: 'e7' }]]]]);
    expect(state.undo).toBeNull();
    expect(calls.reload).toBe(1);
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
    expect(moveOp([{ line: 3 } as { id?: string }], 0, 1)).toBeNull();
  });
});
