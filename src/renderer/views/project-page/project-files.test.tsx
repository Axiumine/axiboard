// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project-files.ts: the project's own files as the page reads them (CLAUDE.md, and the plan and todos drawn from the database as
// plan-tracker.md and todos.md), a new todo written, and the file and the folder the Files tab shows.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({
  own: Object.create(null) as Record<string, unknown>,
  files: new Map<string, unknown>(),
  more: { filesUi: vi.fn(), filesState: vi.fn() },
  alert: vi.fn(),
  changePlan: vi.fn(),
}));

vi.mock('./tabs-calls', () => ({ own: mocks.own }));
vi.mock('./tabs-page', () => ({ more: mocks.more }));
vi.mock('./shell-state', () => ({ ui: () => ({ files: mocks.files }) }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: mocks.alert }));
vi.mock('./plan-model', async (original) => ({ ...(await original<object>()), changePlan: mocks.changePlan }));

import { rememberPlanFiles } from './plan-files';
import { appendTodo, archivedCounts, fileContent, fileKey, loadProjectFiles, selectFilesFolder, selectProjectFile } from './project-files';
import type { PlanData, PlanPhase } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', root: '/demo/alpha' });
const api = { readMemory: vi.fn() };
const paths = { trackerPath: '/t', planPath: '/p', todosPath: '/d' };

/** A phase whose list of items is not there, as main leaves it out of one it has none for. */
const noItems: PlanPhase = { line: 5, title: 'Ship', done: false, ticked: 0, items: [] };
Reflect.deleteProperty(noItems, 'items');
const planData: PlanData = {
  ...paths,
  plan: {
    phases: [
      {
        id: 'ph1',
        line: 1,
        title: 'Build',
        headingDone: true,
        done: true,
        ticked: 1,
        items: [
          { id: 'i1', line: 2, text: 'Compile', done: true },
          { line: 3, text: 'Link', done: false },
        ],
      },
      { id: 'ph2', line: 4, title: 'Gone', done: false, ticked: 0, items: [], archivedAt: '2026-01-01' },
      noItems,
    ],
    done: 1,
    total: 3,
    next: null,
  },
  todos: [
    { id: 't1', line: 1, text: 'Call', done: false },
    { line: 2, text: 'Write', done: true },
    { line: 3, text: 'Old', done: true, archivedAt: 'x' },
  ],
  archive: { phases: 1, phasesDone: 0, todos: 1, todosDone: 1 },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.files.clear();
  Object.assign(mocks.own, {
    fileKey,
    loadProjectFiles: vi.fn().mockResolvedValue(undefined),
    loadProjectPlan: vi.fn().mockResolvedValue(undefined),
  });
  window.api = partly<typeof window.api>(api);
  mocks.changePlan.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('keys and contents', () => {
  test('a file is kept by its project and name; what was not read is null, and what was read empty is empty', () => {
    expect(fileKey(project, 'CLAUDE.md')).toBe('p1:CLAUDE.md');
    expect(fileContent(project, 'CLAUDE.md')).toBeNull();
    mocks.files.set('p1:CLAUDE.md', { content: '', at: 1 });
    expect(fileContent(project, 'CLAUDE.md')).toBe('');
    mocks.files.set('p1:CLAUDE.md', { content: 'rules', at: 1 });
    expect(fileContent(project, 'CLAUDE.md')).toBe('rules');
  });
});

describe('loadProjectFiles', () => {
  test('reads CLAUDE.md and asks for the plan once for the two plan files', async () => {
    api.readMemory.mockResolvedValue('rules');
    await loadProjectFiles(project);
    expect(api.readMemory).toHaveBeenCalledTimes(1);
    expect(api.readMemory).toHaveBeenCalledWith('/demo/alpha/CLAUDE.md');
    expect(fileContent(project, 'CLAUDE.md')).toBe('rules');
    expect(mocks.own.loadProjectPlan).toHaveBeenCalledTimes(1);
    expect(mocks.own.loadProjectPlan).toHaveBeenCalledWith(project);
  });

  test('an unreadable file, or one that is not text, is an empty one', async () => {
    api.readMemory.mockRejectedValue(new Error('denied'));
    await loadProjectFiles(project, { names: ['CLAUDE.md'] });
    expect(fileContent(project, 'CLAUDE.md')).toBe('');
    api.readMemory.mockResolvedValue({ not: 'text' });
    await loadProjectFiles(project, { names: ['CLAUDE.md'], force: true });
    expect(fileContent(project, 'CLAUDE.md')).toBe('');
    expect(mocks.own.loadProjectPlan).not.toHaveBeenCalled();
  });

  test('only the plan files means no file read', async () => {
    await loadProjectFiles(project, { names: ['todos.md'] });
    expect(api.readMemory).not.toHaveBeenCalled();
    expect(mocks.own.loadProjectPlan).toHaveBeenCalledTimes(1);
  });

  test('a file read less than five seconds ago is not read again, unless forced', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    api.readMemory.mockResolvedValue('v1');
    await loadProjectFiles(project, { names: ['CLAUDE.md'] });
    vi.setSystemTime(12_000);
    await loadProjectFiles(project, { names: ['CLAUDE.md'] });
    expect(api.readMemory).toHaveBeenCalledTimes(1);
    await loadProjectFiles(project, { names: ['CLAUDE.md'], force: true });
    expect(api.readMemory).toHaveBeenCalledTimes(2);
    vi.setSystemTime(20_000);
    await loadProjectFiles(project, { names: ['CLAUDE.md'] });
    expect(api.readMemory).toHaveBeenCalledTimes(3);
  });
});

describe('rememberPlanFiles', () => {
  test('without an answer a file never read becomes an empty one, and one already read stays', () => {
    mocks.files.set('p1:todos.md', { content: '- [ ] kept\n', at: 1 });
    rememberPlanFiles(project, null);
    expect(fileContent(project, 'plan-tracker.md')).toBe('');
    expect(fileContent(project, 'todos.md')).toBe('- [ ] kept\n');
    rememberPlanFiles(project, undefined);
    expect(fileContent(project, 'todos.md')).toBe('- [ ] kept\n');
  });

  test('draws the active phases and todos as the two files, and counts what the archive holds', () => {
    rememberPlanFiles(project, planData);
    expect(fileContent(project, 'plan-tracker.md')).toBe('## [x] Build\n- [x] Compile\n- [ ] Link\n\n## Ship\n');
    expect(fileContent(project, 'todos.md')).toBe('- [ ] Call\n- [x] Write\n');
    expect(archivedCounts(project)).toEqual({ phases: 1, phasesDone: 0, todos: 1, todosDone: 1 });
  });

  test('an answer with no plan and no todos draws two empty files', () => {
    rememberPlanFiles(project, { ...paths });
    expect(fileContent(project, 'plan-tracker.md')).toBe('');
    expect(fileContent(project, 'todos.md')).toBe('');
  });

  test('a project that has not been read has nothing archived', () => {
    expect(archivedCounts(project)).toEqual({ phases: 0, phasesDone: 0, todos: 0, todosDone: 0 });
    mocks.files.set('p1:plan-tracker.md', { content: '', at: 1 });
    expect(archivedCounts(project).phases).toBe(0);
  });
});

describe('appendTodo', () => {
  test('adds an open todo and reads the files again', async () => {
    expect(await appendTodo(project, 'Call')).toBe(true);
    expect(mocks.changePlan).toHaveBeenCalledWith(project, [{ op: 'add_todo', text: 'Call' }]);
    expect(mocks.own.loadProjectFiles).toHaveBeenCalledTimes(1);
  });

  test('says why a todo was refused', async () => {
    mocks.changePlan.mockResolvedValue('too long');
    expect(await appendTodo(project, 'Call')).toBe(false);
    expect(mocks.alert).toHaveBeenCalledWith('too long');
    expect(mocks.own.loadProjectFiles).not.toHaveBeenCalled();
  });
});

describe('selectProjectFile', () => {
  function select(name: string): { root: string | null; selected: string | null; expanded: Set<string> } {
    const ui = { root: null as string | null };
    const state = { selected: null as string | null, expanded: new Set<string>() };
    mocks.more.filesUi.mockReturnValue(ui);
    mocks.more.filesState.mockReturnValue(state);
    selectProjectFile(project, name);
    expect(mocks.more.filesState).toHaveBeenCalledWith(project, '/demo/alpha');
    return { root: ui.root, ...state };
  }

  test("the Files tab shows a file of the project's folder", () => {
    expect(select('CLAUDE.md')).toEqual({ root: '/demo/alpha', selected: 'CLAUDE.md', expanded: new Set() });
  });

  test('a file of an attached folder, and a folder alone, turn the tab to that folder', () => {
    const ui = { root: null as string | null };
    mocks.more.filesUi.mockReturnValue(ui);
    mocks.more.filesState.mockReturnValue({ selected: null, expanded: new Set<string>() });
    selectProjectFile(project, 'README.md', '/demo/attached');
    expect(ui.root).toBe('/demo/attached');
    expect(mocks.more.filesState).toHaveBeenCalledWith(project, '/demo/attached');
    selectFilesFolder(project, '/demo/alpha');
    expect(ui.root).toBe('/demo/alpha');
  });

  test('opens the folders of a nested file, with either separator', () => {
    expect(must(select('docs/guides/a.md').expanded)).toEqual(new Set(['docs', 'docs/guides']));
    expect(select('docs\\guides\\a.md').expanded).toEqual(new Set(['docs', 'docs\\guides']));
  });
});
