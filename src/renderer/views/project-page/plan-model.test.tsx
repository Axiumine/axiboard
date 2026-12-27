// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-model.ts: the data of the Plan and Todos tabs: what get-project-plan answered per project, the links between items and
// sessions, the prompts a Start button hands a new session and the signature that tells whether a refetch changed anything.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({
  own: { planState: vi.fn(), linksFor: vi.fn() },
  sessions: new Map<string, unknown>(),
  remember: vi.fn(),
}));

vi.mock('./tabs-calls', () => ({ own: mocks.own }));
vi.mock('./tabs-page', () => ({ lexical: { sessionMap: () => mocks.sessions } }));
vi.mock('./project-files', () => ({ rememberPlanFiles: mocks.remember }));

import { active, changePlan, itemPrompt, keepShowsArchived, linkedSessions, linksFor, loadProjectPlan, phaseKey, phasePrompt, planReadOnly, planSignature, planState, planTabState, showsArchived, todoPrompt } from './plan-model';
import type { PlanData, PlanLink, PlanPhase } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1' });
const api = { getProjectPlan: vi.fn(), applyPlanOps: vi.fn() };

const paths = { trackerPath: '/t.md', planPath: '/p.md', todosPath: '/d.md' };
const phase: PlanPhase = {
  id: 'ph1',
  line: 3,
  title: 'Build',
  done: false,
  ticked: 1,
  items: [
    { id: 'i1', line: 4, text: 'first', done: true },
    { id: 'i2', line: 5, text: 'second', done: false },
    { line: 6, text: 'third', done: false },
  ],
};
const link = (itemText: string, sessionId: string, file = 'plan'): PlanLink => ({ file, itemText, sessionId, kind: 'start', at: '1' });

beforeEach(() => {
  vi.resetAllMocks();
  planTabState.clear();
  mocks.sessions.clear();
  mocks.own.planState.mockImplementation(planState);
  mocks.own.linksFor.mockImplementation(linksFor);
  window.api = partly<typeof window.api>(api);
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the archive choice', () => {
  test('is yes until it is unticked, and kept in the storage', () => {
    expect(showsArchived()).toBe(true);
    keepShowsArchived(false);
    expect(localStorage.getItem('projects.showArchivedPhases')).toBe('0');
    expect(showsArchived()).toBe(false);
    keepShowsArchived(true);
    expect(localStorage.getItem('projects.showArchivedPhases')).toBe('1');
    expect(showsArchived()).toBe(true);
  });

  test('stays yes, and loses nothing, when the storage is not there', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(showsArchived()).toBe(true);
    expect(() => keepShowsArchived(false)).not.toThrow();
  });
});

describe('small helpers', () => {
  test('active drops the archived entries', () => {
    expect(active([{ archivedAt: null }, { archivedAt: '2026-01-01' }, {}])).toHaveLength(2);
    expect(active(undefined)).toEqual([]);
  });

  test('phaseKey is the id, or the line of a plan without ids', () => {
    expect(phaseKey({ id: 'ph1', line: 3 })).toBe('ph1');
    expect(phaseKey({ line: 3 })).toBe(3);
  });

  test('planReadOnly is true for a plan that stayed in its files', () => {
    expect(planReadOnly({ ...paths, store: 'files' })).toBe(true);
    expect(planReadOnly({ ...paths, store: 'db' })).toBe(false);
    expect(planReadOnly(null)).toBe(false);
  });

  test('planState makes one state per project and returns the same one after', () => {
    const first = planState(project);
    expect(first).toEqual({ data: null, error: null, expanded: new Set(), showDone: false });
    expect(planState(project)).toBe(first);
    expect(planTabState.get('p1')).toBe(first);
  });
});

describe('loadProjectPlan', () => {
  test('keeps the answer and remembers the files from it', async () => {
    const answer = { ok: true, ...paths };
    api.getProjectPlan.mockResolvedValue(answer);
    const state = await loadProjectPlan(project);
    expect(api.getProjectPlan).toHaveBeenCalledWith('p1', { archive: false });
    expect(state.data).toBe(answer);
    expect(state.error).toBeNull();
    expect(mocks.remember).toHaveBeenCalledWith(project, answer);
  });

  test('asks for the archive only for the tab that lists it', async () => {
    api.getProjectPlan.mockResolvedValue({ ok: true, ...paths });
    const state = planState(project);
    state.onPlanTab = true;
    await loadProjectPlan(project);
    expect(api.getProjectPlan).toHaveBeenLastCalledWith('p1', { archive: true });
    keepShowsArchived(false);
    await loadProjectPlan(project);
    expect(api.getProjectPlan).toHaveBeenLastCalledWith('p1', { archive: false });
    state.showDone = true;
    await loadProjectPlan(project);
    expect(api.getProjectPlan).toHaveBeenLastCalledWith('p1', { archive: true });
  });

  test('keeps the reason of an answer that failed, or a default one', async () => {
    api.getProjectPlan.mockResolvedValue({ ok: false, error: 'no plan' });
    expect((await loadProjectPlan(project)).error).toBe('no plan');
    api.getProjectPlan.mockResolvedValue(null);
    const state = await loadProjectPlan(project);
    expect(state.data).toBeNull();
    expect(state.error).toBe('Could not read the plan');
    expect(mocks.remember).toHaveBeenLastCalledWith(project, null);
  });

  test('keeps the message of a call that threw', async () => {
    api.getProjectPlan.mockRejectedValue(new Error('offline'));
    const state = await loadProjectPlan(project);
    expect(state.error).toBe('offline');
    expect(state.data).toBeNull();
  });
});

describe('changePlan', () => {
  const ops = [{ op: 'set_done' as const, id: 'i1', done: true }];

  test('is null when the change was made', async () => {
    api.applyPlanOps.mockResolvedValue({ ok: true });
    expect(await changePlan(project, ops)).toBeNull();
    expect(api.applyPlanOps).toHaveBeenCalledWith('p1', ops);
  });

  test('says why it was not made', async () => {
    api.applyPlanOps.mockResolvedValue({ ok: false, error: 'stale id' });
    expect(await changePlan(project, ops)).toBe('stale id');
    api.applyPlanOps.mockResolvedValue(undefined);
    expect(await changePlan(project, ops)).toBe('Could not change the plan');
    api.applyPlanOps.mockRejectedValue(new Error('offline'));
    expect(await changePlan(project, ops)).toBe('offline');
  });
});

describe('links', () => {
  const data: PlanData = { ...paths, links: [link('first', 's1'), link('first', 's2'), link('first', 's1'), link('other', 's3'), link('first', 's4', 'todos')] };

  test('linksFor keeps the links of one item of one file', () => {
    expect(linksFor(data, 'plan', 'first').map((l) => l.sessionId)).toEqual(['s1', 's2', 's1']);
    expect(linksFor(null, 'plan', 'first')).toEqual([]);
    expect(linksFor({ ...paths }, 'plan', 'first')).toEqual([]);
  });

  test('linkedSessions lists each known session once, most recent first', () => {
    const s1 = { sessionId: 's1' };
    const s2 = { sessionId: 's2' };
    mocks.sessions.set('s1', s1);
    mocks.sessions.set('s2', s2);
    expect(linkedSessions(data, 'plan', 'first').map((entry) => entry.session)).toEqual([s1, s2]);
    expect(must(linkedSessions(data, 'plan', 'first')[0]).link).toBe(must(data.links)[2]);
    mocks.sessions.delete('s1');
    expect(linkedSessions(data, 'plan', 'first').map((entry) => entry.session)).toEqual([s2]);
    expect(linkedSessions(null, 'plan', 'first')).toEqual([]);
  });
});

describe('the prompts', () => {
  test('a phase of a plan in the database names the phase, its open items and update_plan', () => {
    const prompt = phasePrompt({ ...paths, store: 'db' }, phase);
    expect(prompt).toContain('"Build" (id ph1)');
    expect(prompt).toContain('Open items:\n- second (id i2)\n- third');
    expect(prompt).not.toContain('first');
    expect(prompt).toContain('update_plan (set_done)');
  });

  test('a phase with every item done has no open items to list', () => {
    const done: PlanPhase = { line: 3, title: 'Build', done: false, ticked: 1, items: [{ line: 4, text: 'first', done: true }] };
    const prompt = phasePrompt({ ...paths }, done);
    expect(prompt).not.toContain('Open items');
    expect(prompt).toContain('"Build". Axiboard');
  });

  test('a phase of a plan in its files points at the tracker', () => {
    const prompt = phasePrompt({ ...paths, store: 'files' }, phase);
    expect(prompt).toContain('The tracker is /t.md.');
    expect(prompt).toContain('Open items:\n- second\n- third');
    expect(prompt).toContain('tick it in the tracker');
    const none = phasePrompt({ ...paths, store: 'files' }, { ...phase, items: [] });
    expect(none).not.toContain('Open items');
  });

  test('an item, in the database or in the files', () => {
    expect(itemPrompt({ ...paths }, phase, must(phase.items[1]))).toContain("of the project's plan (id i2). Axiboard keeps the plan");
    expect(itemPrompt({ ...paths }, phase, must(phase.items[2]))).toContain("of the project's plan. Axiboard");
    const files = itemPrompt({ ...paths, store: 'files' }, phase, must(phase.items[1]));
    expect(files).toContain('The tracker is /t.md.\n\nsecond');
  });

  test('a todo, in the database, in the files, or with no plan answer yet', () => {
    expect(todoPrompt({ ...paths, store: 'files' }, { text: 'call' })).toContain('from /d.md:\n\ncall');
    expect(todoPrompt({ todosPath: '/d.md', store: 'db' }, { id: 't9', text: 'call' })).toContain('todo of the project (id t9)');
    expect(todoPrompt(null, { text: 'call' })).toContain('todo of the project. Axiboard keeps the todos');
    expect(todoPrompt(undefined, { text: 'call' })).toContain('update_plan (set_done)');
  });
});

describe('planSignature', () => {
  const noItems: PlanPhase = { ...phase, id: 'ph2' };
  Reflect.deleteProperty(noItems, 'items');
  const plan = { phases: [phase, noItems], done: 0, total: 2, next: null };
  const data: PlanData = {
    ...paths,
    plan,
    todos: [{ id: 't1', line: 1, text: 'call', done: false }],
    links: [link('first', 's1'), link('call', 's2', 'todos')],
    store: 'db',
    migrationError: null,
  };
  const state = (value: PlanData | null, error: string | null = null) => ({ data: value, error });

  test('names the error while there is no data', () => {
    expect(planSignature(state(null, 'offline'), 'plan')).toBe('error:offline');
    expect(planSignature(state(null), 'plan')).toBe('error:');
  });

  test('the Plan tab signs the phases, their items and its own links', () => {
    const signature = JSON.parse(planSignature(state(data), 'plan')) as unknown[][];
    expect(signature[0]).toEqual([
      [
        'ph1',
        3,
        'Build',
        false,
        [
          ['i1', 4, 'first', true],
          ['i2', 5, 'second', false],
          [null, 6, 'third', false],
        ],
      ],
      ['ph2', 3, 'Build', false, []],
    ]);
    expect(signature[1]).toEqual([['first', 's1', 'start']]);
    expect(signature[2]).toEqual(['db', null, null]);
  });

  test('the Todos tab signs the todos and its own links', () => {
    const signature = JSON.parse(planSignature(state(data), 'todos')) as unknown[][];
    expect(signature[0]).toEqual([['t1', 1, 'call', false]]);
    expect(signature[1]).toEqual([['call', 's2', 'start']]);
  });

  test('a plan answer with no phases, todos or links signs as empty, and a change shows', () => {
    const bare: PlanData = { ...paths };
    const before = planSignature(state(bare), 'plan');
    expect(JSON.parse(before)).toEqual([[], [], [null, null, null]]);
    expect(JSON.parse(planSignature(state(bare), 'todos'))).toEqual([[], [], [null, null, null]]);
    expect(planSignature(state({ ...bare, store: 'files' }), 'plan')).not.toBe(before);
  });
});
