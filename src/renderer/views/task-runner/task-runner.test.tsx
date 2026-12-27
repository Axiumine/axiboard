// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The task runner's project side: finding a project, hydrating its tasks, the task buttons with their running
// count, and the task popover (its place on the page, its dismissal, its renders after a run changes).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  updateProjectTaskIndicators: vi.fn(),
  helpers: {},
}));
vi.mock('../../app/shell/core', () => ({ setActiveSession: vi.fn() }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('../plans/controller', () => ({ hideViewerPanels: vi.fn() }));
vi.mock('../project-page/routing', () => ({ onTaskLogShown: vi.fn() }));
vi.mock('../projects/list-rows', () => ({ updateProjectTaskIndicators: h.updateProjectTaskIndicators }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => h.helpers }));
vi.mock('../../terminal/terminal-manager', () => ({ platformIsMac: () => false }));

import { app } from '../../app/shell/state';
import { activeTaskView, applyTaskRun, closeTaskPopover, createProjectTaskButton, dismissTaskPopover, findProject, hydrateProjectTasks, renderTaskPopover, showTaskPopover, taskLogViews, taskRunnerPageVariables, tasksByPath, taskViewOnScreen, updateProjectTaskButtons, updateTaskButton } from './task-runner';
import type { ProjectTask, TaskProject } from './task-runner';
import { rectWith } from '../../../../testing/git-graph/kit';

/** The value, or a failure that says it is missing. */
function got<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
}

type Api = Record<'listTasksForProjects' | 'stopTask' | 'stopAllTasks', ReturnType<typeof vi.fn>>;
const api: Api = { listTasksForProjects: vi.fn(), stopTask: vi.fn(), stopAllTasks: vi.fn() };

const project = (path: string, extra: Partial<TaskProject> = {}): TaskProject => ({ projectPath: path, tasks: [], ...extra });
const running = { state: 'running', running: true };

beforeEach(() => {
  Object.assign(window, { api });
  h.helpers = {};
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  tasksByPath.clear();
  taskLogViews.clear();
  taskRunnerPageVariables.activeTaskView.set(null);
  document.body.replaceChildren();
});
afterEach(() => {
  closeTaskPopover();
  vi.useRealTimers();
  vi.restoreAllMocks();
  h.updateProjectTaskIndicators.mockClear();
  for (const fn of Object.values(api)) fn.mockReset();
});

describe('findProject', () => {
  it('looks in the cached projects, then in all of them, then in the folders the task api listed', () => {
    Object.assign(app, { cachedProjects: [project('/a')], cachedAllProjects: [project('/b')] });
    tasksByPath.set('/c', { tasks: [{ label: 't' }], error: 'bad', hasTaskFile: true });
    expect(findProject('/a')).toBe(app.cachedProjects[0]);
    expect(findProject('/b')).toBe(app.cachedAllProjects[0]);
    expect(findProject('/c')).toEqual({ projectPath: '/c', tasks: [{ label: 't' }], taskError: 'bad', hasTaskFile: true });
    expect(findProject('/none')).toBeNull();
  });
});

describe('hydrateProjectTasks', () => {
  it('asks for nothing when there is no folder', async () => {
    await hydrateProjectTasks([[]]);
    expect(api.listTasksForProjects).not.toHaveBeenCalled();
  });

  it('keeps what it had when the api fails', async () => {
    api.listTasksForProjects.mockRejectedValue(new Error('down'));
    await hydrateProjectTasks([[project('/a')]]);
    expect(tasksByPath.size).toBe(0);
  });

  it('gives each project and each folder its listing, and empty defaults to what is missing', async () => {
    const a = project('/a');
    const b = project('/b');
    const x = { projectPath: '/x' };
    api.listTasksForProjects.mockResolvedValue({
      '/a': { tasks: [{ label: 'build' }], error: null, hasTaskFile: true },
      '/x': { error: 'oops' },
    });
    await hydrateProjectTasks([[a], [b, x]], ['/a', '/y']);
    expect(api.listTasksForProjects).toHaveBeenCalledWith(['/a', '/b', '/x', '/y']);
    expect(x).toMatchObject({ tasks: [], taskError: 'oops', hasTaskFile: false });
    expect(a).toMatchObject({ tasks: [{ label: 'build' }], taskError: null, hasTaskFile: true });
    expect(b).toMatchObject({ tasks: [], taskError: null, hasTaskFile: false });
    expect(tasksByPath.get('/x')).toEqual({ tasks: [], error: 'oops', hasTaskFile: false });
    expect(tasksByPath.get('/y')).toEqual({ tasks: [], error: null, hasTaskFile: false });
  });
});

describe('the task buttons', () => {
  it('is made for a project, a worktree and a union of folders, with the title of its error', () => {
    const plain = createProjectTaskButton(project('/a'));
    expect(plain.className).toBe('project-task-btn');
    expect(plain.dataset.projectPath).toBe('/a');
    expect(plain.dataset.projectPaths).toBeUndefined();
    expect(plain.title).toBe('Set up project tasks');
    const union = createProjectTaskButton(project('/a', { projectPaths: ['/a', '/b'], taskError: 'Bad file' }), true);
    expect(union.className).toBe('project-task-btn worktree-task-btn error');
    expect(union.dataset.projectPaths).toBe('/a\n/b');
    expect(union.title).toBe('Bad file');
    expect(union.classList.contains('error')).toBe(true);
  });

  it('shows the running count, with singular and plural titles', () => {
    const button = createProjectTaskButton(project('/a'));
    const badge = got(button.querySelector<HTMLElement>('.project-task-count'));
    updateTaskButton(button, project('/a', { tasks: [{ label: 'a', run: running }] }));
    expect([badge.textContent, badge.style.display, button.title, button.classList.contains('running')]).toEqual(['1', '', '1 task running', true]);
    updateTaskButton(
      button,
      project('/a', {
        tasks: [
          { label: 'a', run: running },
          { label: 'b', run: running },
        ],
      }),
    );
    expect([badge.textContent, button.title]).toEqual(['2', '2 tasks running']);
    updateTaskButton(button, project('/a', { hasTaskFile: true }));
    expect([badge.textContent, badge.style.display, button.title, button.classList.contains('running')]).toEqual(['', 'none', 'Run project task', false]);
    updateTaskButton(button, null);
    expect(button.title).toBe('Set up project tasks');
  });

  it('works on a button that has no badge', () => {
    const bare = document.createElement('button');
    updateTaskButton(bare, project('/a', { taskError: 'broken' }));
    expect([bare.title, bare.classList.contains('error')]).toEqual(['broken', true]);
  });

  it('updates the buttons of a folder, and the ones of a union that holds it, then the indicators', () => {
    Object.assign(app, { cachedProjects: [project('/a', { tasks: [{ label: 'a', run: running }] })] });
    const own = createProjectTaskButton(project('/a'));
    const other = createProjectTaskButton(project('/z'));
    const unionIn = createProjectTaskButton(project('/u', { projectPaths: ['/a', '/b'] }));
    unionIn.dataset.projectId = 'u1';
    const unionOut = createProjectTaskButton(project('/v', { projectPaths: ['/c'] }));
    document.body.append(own, other, unionIn, unionOut);
    const pseudo = project('/u', {
      tasks: [
        { label: 'x', run: running },
        { label: 'y', run: running },
      ],
    });
    const findTreeProject = vi.fn((id: string) => (id === 'u1' ? { id } : null));
    h.helpers = { findTreeProject, taskPseudoProject: () => pseudo };
    updateProjectTaskButtons('/a');
    expect(own.title).toBe('1 task running');
    expect(other.title).toBe('Set up project tasks');
    expect(unionIn.title).toBe('2 tasks running');
    expect(unionOut.title).toBe('Set up project tasks');
    expect(findTreeProject).toHaveBeenCalledTimes(1);
    expect(h.updateProjectTaskIndicators).toHaveBeenCalledWith('/a');
  });

  it('leaves a union alone when the page has no tree helpers, or no node for it', () => {
    const union = createProjectTaskButton(project('/u', { projectPaths: ['/a'] }));
    union.dataset.projectId = 'u1';
    document.body.append(union);
    union.title = 'kept';
    updateProjectTaskButtons('/a');
    expect(union.title).toBe('kept');
    h.helpers = { findTreeProject: () => null, taskPseudoProject: () => project('/u') };
    updateProjectTaskButtons('/a');
    expect(union.title).toBe('kept');
    h.helpers = { findTreeProject: () => ({}) };
    updateProjectTaskButtons('/a');
    expect(union.title).toBe('kept');
  });
});

/** An anchor with a place on the page. */
function anchorAt(rect: Record<string, number>): HTMLElement {
  const anchor = document.createElement('button');
  anchor.getBoundingClientRect = () => rectWith(rect);
  document.body.append(anchor);
  return anchor;
}
const popoverEl = (): HTMLElement | null => document.querySelector('.task-popover');
const press = (target: Element): void => {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
};

describe('the task popover', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
  });

  it('opens under its anchor, within the window, one at a time', () => {
    const anchor = anchorAt({ right: 400, bottom: 100, top: 80 });
    showTaskPopover(project('/a', { tasks: [{ label: 'build' }] }), anchor);
    const first = got(popoverEl());
    expect([first.style.width, first.style.left, first.style.top]).toEqual(['320px', '80px', '106px']);
    expect(first.querySelectorAll('.task-popover-row')).toHaveLength(1);
    expect(taskRunnerPageVariables.openTaskPopover.get()).toMatchObject({ projectPath: '/a', anchor, projectPaths: null, projectId: null });
    showTaskPopover(project('/b', { id: 'pb', projectPaths: ['/b', '/c'] }), anchorAt({ right: 10, bottom: 10 }));
    expect(document.querySelectorAll('.task-popover')).toHaveLength(1);
    expect(got(popoverEl()).style.left).toBe('8px');
    expect(taskRunnerPageVariables.openTaskPopover.get()).toMatchObject({ projectPath: '/b', projectPaths: ['/b', '/c'], projectId: 'pb' });
  });

  it('keeps inside the right edge, and goes above its anchor when there is no room below', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    showTaskPopover(project('/a'), anchorAt({ right: 1000, top: 700, bottom: 720 }));
    const el = got(popoverEl());
    expect(el.style.left).toBe('680px');
    expect(el.style.top).toBe('394px');
  });

  it('takes the size of the window it is in, or this one when its document has no window', () => {
    vi.spyOn(document, 'defaultView', 'get').mockReturnValue(null);
    showTaskPopover(project('/a'), anchorAt({ right: 500, bottom: 20 }));
    expect(got(popoverEl()).style.left).toBe('180px');
  });

  it('closes on a press elsewhere, not on a press on it or on its anchor', () => {
    const anchor = anchorAt({ right: 400, bottom: 100 });
    const outside = document.createElement('div');
    document.body.append(outside);
    showTaskPopover(project('/a', { tasks: [{ label: 'build' }] }), anchor);
    vi.advanceTimersByTime(0);
    press(got(got(popoverEl()).querySelector('.task-popover-row')));
    expect(popoverEl()).not.toBeNull();
    press(anchor);
    expect(popoverEl()).not.toBeNull();
    press(outside);
    expect(popoverEl()).toBeNull();
    expect(taskRunnerPageVariables.openTaskPopover.get()).toBeNull();
  });

  it('dismissTaskPopover closes it when none of its parts was pressed, and does nothing without one', () => {
    expect(() => dismissTaskPopover(new Event('pointerdown'))).not.toThrow();
    showTaskPopover(project('/a'), anchorAt({ right: 400, bottom: 100 }));
    dismissTaskPopover(new Event('pointerdown'));
    expect(popoverEl()).toBeNull();
  });

  it('is rendered again with the scroll it had, except for an error or no tasks', () => {
    showTaskPopover(project('/a', { tasks: [{ label: 'a' }] }), anchorAt({ right: 400, bottom: 100 }));
    const el = got(popoverEl());
    let top = 40;
    const writes: number[] = [];
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        writes.push(value);
        top = value;
      },
    });
    renderTaskPopover(project('/a', { tasks: [{ label: 'a' }, { label: 'b' }] }), el);
    expect(el.querySelectorAll('.task-popover-row')).toHaveLength(2);
    expect(writes).toEqual([40]);
    renderTaskPopover(project('/a', { taskError: 'bad', tasks: [{ label: 'a' }] }), el);
    renderTaskPopover(project('/a', { tasks: [] }), el);
    expect(writes).toEqual([40]);
    expect(el.querySelector('.task-popover-empty')).not.toBeNull();
    renderTaskPopover({ projectPath: '/a' }, el);
    expect(writes).toEqual([40]);
  });

  it('is on the page variables of the module: the log on screen and the popover', () => {
    expect(activeTaskView()).toBeNull();
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/a', label: 'dev' });
    expect(activeTaskView()).toEqual({ projectPath: '/a', label: 'dev' });
    expect(taskViewOnScreen()).toBe(activeTaskView());
    showTaskPopover(project('/a'), anchorAt({ right: 400, bottom: 100 }));
    const open = taskRunnerPageVariables.openTaskPopover.get();
    expect(open?.projectPath).toBe('/a');
    taskRunnerPageVariables.openTaskPopover.set(null);
    expect(taskRunnerPageVariables.openTaskPopover.get()).toBeNull();
    taskRunnerPageVariables.openTaskPopover.set(open);
    closeTaskPopover();
    expect(popoverEl()).toBeNull();
  });
});

describe('a run that changes while the popover is open', () => {
  const run = (projectPath: string, label: string, extra = {}) => ({ projectPath, label, state: 'running', running: true, ...extra });
  const open = (p: TaskProject) => showTaskPopover(p, anchorAt({ right: 400, bottom: 100 }));

  it('gives the run to the task of each list and of the folder, and draws the project popover again', () => {
    const cached = project('/a', { tasks: [{ label: 'dev' }, { label: 'other' }] });
    const all = project('/a', { tasks: [{ label: 'dev' }] });
    Object.assign(app, { cachedProjects: [cached, project('/q')], cachedAllProjects: [all] });
    const listed: { tasks: ProjectTask[]; error: string | null; hasTaskFile: boolean } = { tasks: [{ label: 'dev' }], error: null, hasTaskFile: true };
    tasksByPath.set('/a', listed);
    open(cached);
    applyTaskRun(run('/a', 'dev'));
    expect(cached.tasks?.[0]?.run?.running).toBe(true);
    expect(cached.tasks?.[1]?.run).toBeUndefined();
    expect(all.tasks?.[0]?.run?.running).toBe(true);
    expect(listed.tasks[0]?.run?.running).toBe(true);
    expect(got(popoverEl()).querySelector('.task-row-state.running')?.textContent).toBe('Running');
    expect(h.updateProjectTaskIndicators).toHaveBeenCalledWith('/a');
  });

  it('ignores a run with no folder or label, and one of a folder the popover is not for', () => {
    open(project('/a', { tasks: [{ label: 'dev' }] }));
    applyTaskRun(null);
    applyTaskRun({ label: 'dev' });
    applyTaskRun({ projectPath: '/a' });
    applyTaskRun(run('/other', 'dev'));
    expect(got(popoverEl()).querySelector('.task-row-state.running')).toBeNull();
  });

  it('draws the union popover again from the tree node of the project', () => {
    const pseudo = project('/u', { tasks: [{ label: 'dev', run: running }] });
    const findTreeProject = vi.fn(() => ({ node: true }));
    h.helpers = { findTreeProject, taskPseudoProject: () => pseudo };
    open(project('/u', { id: 'p1', projectPaths: ['/a', '/b'], tasks: [{ label: 'dev' }] }));
    applyTaskRun(run('/b', 'dev'));
    expect(findTreeProject).toHaveBeenCalledWith('p1');
    expect(got(popoverEl()).querySelector('.task-row-state.running')).not.toBeNull();
  });

  it('leaves the union popover as it is without a node or helpers for it', () => {
    open(project('/u', { projectPaths: ['/a'], tasks: [{ label: 'dev' }] }));
    applyTaskRun(run('/a', 'dev'));
    h.helpers = { findTreeProject: () => null, taskPseudoProject: () => project('/u') };
    applyTaskRun(run('/a', 'dev'));
    h.helpers = { findTreeProject: () => ({}) };
    applyTaskRun(run('/a', 'dev'));
    expect(got(popoverEl()).querySelector('.task-row-state.running')).toBeNull();
  });

  it('leaves the popover of a folder as it is when the folder is no project', () => {
    open(project('/gone', { tasks: [{ label: 'dev' }] }));
    applyTaskRun(run('/gone', 'dev'));
    expect(got(popoverEl()).querySelector('.task-row-state.running')).toBeNull();
  });
});
