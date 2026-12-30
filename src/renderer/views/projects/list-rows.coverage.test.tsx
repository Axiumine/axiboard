// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the project list (list-rows.ts) that are not in the rendered list: the second line and the task badge of
// a row built on its own, the sort time, the sections, the star, and what a row says of its state.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn() }));

import { alertOnTarget } from '../../ui/overlay-target';
import { setListEnv, setStandIns } from './list-env';
import type { ListEnv } from './list-env';
import { applyProjectSubline, projectListGroups, projectRowData, projectRowStats, projectSortTime, projectStarHtml, projectSubline, projectSublineHtml, projectSublineTail, syncProjectSide, toggleProjectStar, updateProjectTaskIndicator, updateProjectTaskIndicators } from './list-rows';
import type { PProject, PSession } from './types';
import { callsOf, first } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const project = (extra: Record<string, unknown> = {}): PProject => partly<PProject>({ id: 'p1', name: 'Shop', root: '/demo/shop', tracks: [], folders: [], ...extra });
const session = (id: string): PSession => ({ sessionId: id });
const HOUR = 3_600_000;

type Mocks = (name: string) => Mock;

/** A stand-in environment: every name answers with a mock (`m`); `values` give the ones a test needs to answer. */
function makeEnv(values: Record<string, unknown>, live: Record<string, () => unknown>): { env: ListEnv; m: Mocks } {
  const made = new Map<string, unknown>(Object.entries(values));
  const dynamic = new Map(Object.entries(live));
  const get = (name: string | symbol): unknown => {
    if (typeof name !== 'string') return undefined;
    const read = dynamic.get(name);
    if (read) return read();
    if (!made.has(name)) made.set(name, vi.fn());
    return made.get(name);
  };
  return { env: new Proxy<ListEnv>(partly<ListEnv>({}), { get: (_t, name) => get(name) }), m: (name) => unchecked<Mock>(get(name)) };
}

let m: Mocks;
let restore: ListEnv;
let sessions: PSession[];
let searchIds: Set<string> | null;
const api = { updateProject: vi.fn<(id: string, fields: Record<string, unknown>) => Promise<unknown>>() };

beforeEach(() => {
  document.body.innerHTML = '';
  sessions = [];
  searchIds = null;
  const made = makeEnv(
    {
      projectSessionsAll: vi.fn(() => sessions),
      sessionEventTime: vi.fn((s: PSession) => (s.sessionId === 'new' ? 2000 : 1000)),
      fileContent: vi.fn(() => ''),
      projectsContent: null,
      groupState: vi.fn(() => 'idle'),
      runningTasksFor: vi.fn(() => 0),
      starIconSvg: vi.fn((filled: boolean) => `<svg data-filled="${String(filled)}"></svg>`),
      findTreeProject: vi.fn(() => null),
      isProjectSnoozed: vi.fn(() => false),
      markButtonHtml: vi.fn(() => '<b>mark</b>'),
      projectDotState: vi.fn(() => 'idle'),
      stateDot: vi.fn(() => '<i>dot</i>'),
      isSessionRunning: vi.fn(() => false),
      archivedCounts: vi.fn(() => ({ phasesDone: 0, phases: 0, todos: 0 })),
      projectsUi: { expandedProjects: {}, searchDrawerOverride: new Map<string, boolean>() },
    },
    { searchMatchIds: () => searchIds },
  );
  m = made.m;
  restore = setListEnv(made.env);
  window.api = unchecked<typeof window.api>(api);
});

afterEach(() => {
  setListEnv(restore);
  setStandIns(null);
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the sort time', () => {
  test('the latest event among the sessions', () => {
    sessions = [session('old'), session('new')];
    expect(projectSortTime(project())).toBe(2000);
  });

  test('a project that woke from a snooze sorts at the wake time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 5, 1, 12, 0));
    const woke = new Date(Date.UTC(2026, 5, 1, 10, 0)).toISOString();
    expect(projectSortTime(project({ snoozedUntil: woke }))).toBe(Date.parse(woke));
  });

  test("without sessions, the project's own activity, then its modified time, then 0", () => {
    expect(projectSortTime(project({ lastActivity: 5000 }))).toBe(5000);
    expect(projectSortTime(project({ modified: '1970-01-01T00:00:07.000Z' }))).toBe(7000);
    expect(projectSortTime(project())).toBe(0);
    expect(projectSortTime(project({ lastActivity: 'not a date' }))).toBe(0);
  });
});

describe('the numbers of the second line', () => {
  test('while the plan files are being read, the plan and the todos are an ellipsis', () => {
    m('fileContent').mockReturnValue(null);
    sessions = [session('a')];
    expect(projectRowStats(project({ tracks: [{ id: 't' }] })).map((stat) => stat.value)).toEqual(['…', '…', '1', '1']);
  });

  test('read, with nothing in them and nothing running, they are dashes', () => {
    expect(projectRowStats(project()).map((stat) => stat.value)).toEqual(['—', '—', '—', '—']);
  });

  test('a project with no tracks list has none', () => {
    expect(
      projectRowStats(project({ tracks: undefined }))
        .map((stat) => stat.value)
        .at(2),
    ).toBe('—');
  });

  test('read, with phases and todos, they are done of all and open of all', () => {
    m('fileContent').mockImplementation((_p: PProject, name: string) => (name === 'plan-tracker.md' ? '## One\n- [x] a\n## Two\n- [ ] b\n' : '- [ ] one\n- [x] two\n'));
    const values = projectRowStats(project()).map((stat) => stat.value);
    expect(values.slice(0, 2)).toEqual(['1/2', '1/2']);
  });
});

describe('what follows the numbers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 5, 1, 12, 0));
  });

  test('needs input comes first', () => {
    m('groupState').mockReturnValue('attention');
    expect(projectSublineTail(project())).toBe('needs input');
  });

  test('a snooze says when it wakes, a woken project when it woke', () => {
    const later = new Date(Date.UTC(2026, 5, 1, 12, 0) + 30 * HOUR).toISOString();
    expect(projectSublineTail(project({ snoozedUntil: later }))).toMatch(/^wakes /);
    const earlier = new Date(Date.UTC(2026, 5, 1, 12, 0) - 2 * HOUR).toISOString();
    expect(projectSublineTail(project({ snoozedUntil: earlier }))).toMatch(/^woke /);
  });

  test('otherwise the latest activity, or nothing', () => {
    expect(projectSublineTail(project({ lastActivity: Date.UTC(2026, 4, 30) }))).not.toBe('');
    expect(projectSublineTail(project())).toBe('');
  });

  test('in words, and as markup with the tail in its own span', () => {
    expect(projectSubline(project())).toBe('Plan — · Todos — · Tracks — · Sessions —');
    const html = projectSublineHtml(project({ lastActivity: Date.UTC(2026, 4, 30) }));
    expect(html).toContain('data-stat="plan"');
    expect(html).toContain('proj-stat-tail');
    expect(projectSublineHtml(project())).not.toContain('proj-stat-tail');
  });

  test('a stand-in for the tail is the one used', () => {
    setStandIns((name) => (name === 'projectSublineTail' ? () => 'custom' : undefined));
    expect(projectSubline(project())).toContain('custom');
    expect(projectSublineHtml(project())).toContain('custom');
  });
});

describe('a row built on its own', () => {
  const rowOf = (inner: string): HTMLElement => {
    const row = document.createElement('div');
    row.append(...new DOMParser().parseFromString(inner, 'text/html').body.childNodes);
    document.body.append(row);
    return row;
  };

  test('its second line is rewritten when it changed, left alone when not', () => {
    const p = project();
    const row = rowOf('<div class="proj-sub"></div>');
    const sub = first(row, '.proj-sub');
    applyProjectSubline(row, p);
    expect(sub.innerHTML).toBe(projectSublineHtml(p));
    expect(sub.getAttribute('aria-label')).toBe(projectSubline(p));
    const marker = first(sub, ':scope > *');
    applyProjectSubline(row, p);
    expect(sub.firstElementChild).toBe(marker);
  });

  test('a row with no second line is left alone', () => {
    const row = rowOf('<span></span>');
    applyProjectSubline(row, project());
    expect(row.innerHTML).toBe('<span></span>');
  });

  test("its task badge shows the count of the project's running tasks", () => {
    const sync = vi.fn();
    setStandIns((name) => (name === 'syncProjectSide' ? sync : undefined));
    const p = project();
    const row = rowOf('<span class="proj-task-indicator"><b class="proj-task-running-count"></b></span>');
    const badge = first(row, '.proj-task-indicator');
    const count = first(row, '.proj-task-running-count');
    m('runningTasksFor').mockReturnValue(2);
    updateProjectTaskIndicator(row, p);
    expect(badge.style.display).toBe('');
    expect(badge.title).toBe('2 tasks running');
    expect(badge.getAttribute('aria-label')).toBe('2 tasks running');
    expect(count.textContent).toBe('2');
    m('runningTasksFor').mockReturnValue(1);
    updateProjectTaskIndicator(row, p);
    expect(badge.title).toBe('1 task running');
    m('runningTasksFor').mockReturnValue(0);
    updateProjectTaskIndicator(row, p);
    expect(badge.style.display).toBe('none');
    expect(count.textContent).toBe('');
    expect(sync).toHaveBeenCalledTimes(3);
    expect(sync).toHaveBeenLastCalledWith(row, p);
  });

  test('a row with no task badge is left alone', () => {
    const sync = vi.fn();
    setStandIns((name) => (name === 'syncProjectSide' ? sync : undefined));
    updateProjectTaskIndicator(rowOf('<span></span>'), project());
    expect(sync).not.toHaveBeenCalled();
  });

  test('a task event updates the rows of the projects that have the folder, as their root or attached', () => {
    const sync = vi.fn();
    setStandIns((name) => (name === 'syncProjectSide' ? sync : undefined));
    const byRoot = project({ id: 'a', root: '/demo/shared' });
    const byFolder = project({ id: 'b', root: '/demo/other', folders: [{ path: '/demo/shared' }] });
    const elsewhere = project({ id: 'c', root: '/demo/else', folders: undefined });
    const trees: Record<string, PProject> = { a: byRoot, b: byFolder, c: elsewhere };
    m('findTreeProject').mockImplementation((id: string) => trees[id] ?? null);
    const badge = '<span class="proj-task-indicator"><b class="proj-task-running-count"></b></span>';
    for (const id of ['a', 'b', 'c', 'gone']) {
      const row = rowOf(badge);
      row.className = 'proj-row';
      row.dataset.projectId = id;
    }
    m('runningTasksFor').mockReturnValue(1);
    updateProjectTaskIndicators('/demo/shared');
    expect(sync).toHaveBeenCalledTimes(2);
    expect(callsOf(sync).map((args) => unchecked<PProject>(args[1]).id)).toEqual(['a', 'b']);
  });

  test('its status side makes room for the + when a state, a count or a task shows', () => {
    const p = project();
    const row = rowOf('<div class="proj-side"></div>');
    const side = first(row, '.proj-side');
    syncProjectSide(row, p, 'done');
    expect(side.classList.contains('has-status')).toBe(false);
    syncProjectSide(row, p, 'attention');
    expect(side.classList.contains('has-status')).toBe(true);
    syncProjectSide(row, p, 'done');
    m('runningTasksFor').mockReturnValue(1);
    syncProjectSide(row, p, 'done');
    expect(side.classList.contains('has-status')).toBe(true);
    m('runningTasksFor').mockReturnValue(0);
    side.insertAdjacentHTML('afterend', '<i class="proj-count"></i>');
    row.insertAdjacentHTML('beforeend', '<i class="proj-count"></i>');
    syncProjectSide(row, p, 'done');
    expect(side.classList.contains('has-status')).toBe(true);
    syncProjectSide(rowOf('<span></span>'), p, 'attention');
  });

  test("its status side takes the project's own state when none is given", () => {
    const row = rowOf('<div class="proj-side"></div>');
    m('projectDotState').mockReturnValue('running');
    syncProjectSide(row, project());
    expect(first(row, '.proj-side').classList.contains('has-status')).toBe(true);
  });
});

describe('the star, the sections, the data of a row', () => {
  test('the star button says what a click does', () => {
    expect(projectStarHtml(project({ starred: true }))).toContain('title="Unstar project"');
    expect(projectStarHtml(project({ starred: true }))).toContain('aria-pressed="true"');
    expect(projectStarHtml(project({ name: '<x>' }))).toContain('aria-label="Star &lt;x&gt;"');
    expect(projectStarHtml(project({ name: 'A" data-planted="1' }))).toContain('aria-label="Star A&quot; data-planted=&quot;1"');
  });

  test('the sections: starred at work, active, snoozed and done on their shelves, starred first', () => {
    const sortTime = (p: PProject): number => Number(p.lastActivity ?? 0);
    const make = (id: string, extra: Record<string, unknown>): PProject => project({ id, ...extra });
    const list = [
      make('a1', { lastActivity: 1 }),
      make('a2', { lastActivity: 3 }),
      make('s1', { starred: true, starRank: 1, lastActivity: 1 }),
      make('s2', { starred: true, starRank: 0, lastActivity: 1 }),
      make('s3', { starred: true, lastActivity: 9 }),
      make('z1', { snooze: true, snoozedUntil: '2026-08-01T00:00:00Z' }),
      make('z2', { snooze: true, starred: true, snoozedUntil: '2026-07-01T00:00:00Z' }),
      make('z3', { snooze: true, snoozedUntil: '2026-06-01T00:00:00Z' }),
      make('z4', { snooze: true, snoozedUntil: '2026-06-02T00:00:00Z' }),
      make('d1', { status: 'done', lastActivity: 1 }),
      make('d2', { status: 'done', lastActivity: 5 }),
      make('d3', { status: 'done', starred: true, lastActivity: 0 }),
    ];
    const groups = projectListGroups(list, { isSnoozed: (p) => p.snooze === true, sortTime });
    expect(groups.starred.map((p) => p.id)).toEqual(['s2', 's1', 's3']);
    expect(groups.active.map((p) => p.id)).toEqual(['a2', 'a1']);
    expect(groups.snoozed.map((p) => p.id)).toEqual(['z2', 'z3', 'z4', 'z1']);
    expect(groups.done.map((p) => p.id)).toEqual(['d3', 'd2', 'd1']);
  });

  test('starring changes the row at once, then main keeps it and the list loads again', async () => {
    const render = vi.fn();
    setStandIns((name) => (name === 'renderProjectList' ? render : undefined));
    api.updateProject.mockResolvedValue(undefined);
    const p = project();
    await toggleProjectStar(p);
    expect(p.starred).toBe(true);
    expect(render).toHaveBeenCalledTimes(1);
    expect(api.updateProject).toHaveBeenCalledWith('p1', { starred: true });
    expect(m('loadProjects')).toHaveBeenCalledTimes(1);
  });

  test('a refusal puts the star back and says why', async () => {
    const render = vi.fn();
    setStandIns((name) => (name === 'renderProjectList' ? render : undefined));
    api.updateProject.mockResolvedValue({ error: 'locked' });
    const p = project({ starred: true });
    await toggleProjectStar(p);
    expect(p.starred).toBe(true);
    expect(render).toHaveBeenCalledTimes(2);
    expect(alertOnTarget).toHaveBeenCalledWith('locked');
    expect(m('loadProjects')).not.toHaveBeenCalled();
  });

  test('the data of a row: its marks, its state, whether it is under search', () => {
    sessions = [session('a'), session('b')];
    m('isSessionRunning').mockImplementation((id: string) => id === 'a');
    m('runningTasksFor').mockReturnValue(3);
    searchIds = new Set(['p1']);
    const data = projectRowData(project({ starred: true, status: 'done' }), { ordered: true });
    expect(data).toMatchObject({ id: 'p1', title: '/demo/shop', name: 'Shop', done: true, starred: true, runningCount: 1, taskCount: 3, hasStatus: true, ordered: true, searching: true, dotHtml: '<i>dot</i>' });
  });

  test('a quiet row has no status', () => {
    m('projectDotState').mockReturnValue('none');
    const data = projectRowData(project());
    expect(data).toMatchObject({ done: false, starred: false, runningCount: 0, hasStatus: false, ordered: false, searching: false, bound: null });
  });
});
