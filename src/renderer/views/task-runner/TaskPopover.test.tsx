// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The body of the task popover: header, error or empty note, the groups and the rows with their buttons.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskPopoverBody } from './TaskPopover';
import type { PopoverActions } from './TaskPopover';
import type { ProjectTask, TaskProject } from './model';
import { must } from '../../../../testing/must';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const stopAllTasks = vi.fn<(path: string) => Promise<void>>(() => Promise.resolve());
const stopTask = vi.fn<(path: string, label: string) => Promise<void>>(() => Promise.resolve());

function actions(): PopoverActions {
  return {
    closeTaskPopover: vi.fn(),
    showTaskLog: vi.fn(() => Promise.resolve()),
    runProjectTask: vi.fn(() => Promise.resolve()),
    restartProjectTask: vi.fn(() => Promise.resolve()),
  };
}

const project = (tasks: ProjectTask[], extra: Partial<TaskProject> = {}): TaskProject => ({ projectPath: '/work/demo', tasks, ...extra });
const body = (p: TaskProject, a: PopoverActions) => render(<TaskPopoverBody project={p} actions={a} />);
const row = (label: string) => must(document.querySelector<HTMLElement>(`.task-popover-row[data-task-label="${label}"]`));

beforeEach(() => {
  Object.assign(window, { api: { stopAllTasks, stopTask } });
});
afterEach(() => {
  stopAllTasks.mockClear();
  stopTask.mockClear();
  Reflect.deleteProperty(window, 'api');
});

describe('TaskPopoverBody header and notes', () => {
  it('shows the configuration error and nothing else', () => {
    body(project([{ label: 'a' }], { taskError: 'bad json' }), actions());
    expect(screen.getByText('Task configuration error')).toBeInTheDocument();
    expect(document.querySelector('.task-popover-error')?.textContent).toBe('bad json');
    expect(document.querySelector('.task-popover-row')).toBeNull();
  });

  it('says there are no tasks in a task file, and how to get started without one', () => {
    const first = body(project([], { hasTaskFile: true }), actions());
    expect(document.querySelector('.task-popover-empty')?.textContent).toBe('No tasks are configured in .vscode/tasks.json.');
    first.unmount();
    body({ projectPath: '/work/demo' }, actions());
    expect(document.querySelector('.task-popover-empty')?.textContent).toBe('Create a .vscode/tasks.json to get started.');
  });

  it('has no Stop all while nothing runs, and a plural title when several run', () => {
    const idle = body(project([{ label: 'a' }]), actions());
    expect(document.querySelector('.task-popover-stop-all')).toBeNull();
    expect(screen.getByText('Project tasks')).toBeInTheDocument();
    idle.unmount();
    body(
      project([
        { label: 'a', run: { running: true, state: 'running' } },
        { label: 'b', run: { running: true, state: 'running' } },
      ]),
      actions(),
    );
    expect(screen.getByTitle('Stop all 2 running tasks')).toBeInTheDocument();
  });

  it('Stop all stops every folder of a union, and one folder otherwise', async () => {
    const running = { label: 'a', run: { running: true, state: 'running' } };
    const union = body(project([running], { projectPaths: ['/x', '/y'] }), actions());
    const button = screen.getByTitle<HTMLButtonElement>('Stop all 1 running task');
    fireEvent.click(button);
    await waitFor(() => expect(stopAllTasks).toHaveBeenCalledTimes(2));
    expect(stopAllTasks.mock.calls).toEqual([['/x'], ['/y']]);
    expect(button.disabled).toBe(true);
    union.unmount();
    stopAllTasks.mockClear();
    body(project([running]), actions());
    fireEvent.click(screen.getByTitle('Stop all 1 running task'));
    await waitFor(() => expect(stopAllTasks).toHaveBeenCalledWith('/work/demo'));
  });
});

describe('TaskPopoverBody groups', () => {
  it('opens a group per folder with a group label, or an inherited task source', () => {
    const tasks: ProjectTask[] = [{ label: 'a', groupLabel: 'Frontend', projectPath: '/work/web' }, { label: 'b', groupLabel: 'Frontend', projectPath: '/work/web' }, { label: 'c', projectPath: '/work/api', taskSource: { inherited: true, parentPath: '/work', filePath: '/work/.vscode/tasks.json' } }, { label: 'd' }];
    body(project(tasks), actions());
    const groups = [...document.querySelectorAll('.task-popover-group')];
    expect(groups.map((g) => g.firstChild?.textContent)).toEqual(['Frontend', 'api']);
    const inherited = document.querySelector('.task-popover-inherited');
    expect(inherited?.textContent).toBe('Inherited from work');
    expect(inherited?.getAttribute('title')).toBe('/work/.vscode/tasks.json');
    expect(document.querySelectorAll('.task-popover-row')).toHaveLength(4);
  });
});

describe('TaskPopoverBody rows', () => {
  it('describes a row by its error, its detail, the compound type or the type', () => {
    body(
      project([
        { label: 'err', error: 'broken', detail: 'ignored' },
        { label: 'det', detail: 'Builds it' },
        { label: 'cmp', type: 'compound' },
        { label: 'typ', type: 'shell' },
      ]),
      actions(),
    );
    const detail = (label: string) => row(label).querySelector('.task-row-detail')?.textContent;
    expect([detail('err'), detail('det'), detail('cmp'), detail('typ')]).toEqual(['broken', 'Builds it', 'Compound task', 'shell']);
  });

  it('shows why a failed task failed, with a View log button', async () => {
    const a = actions();
    body(
      project([
        { label: 'e', run: { state: 'failed', error: 'spawn ENOENT', exitCode: 1 } },
        { label: 'x', run: { state: 'failed', exitCode: 3 } },
        { label: 'n', run: { state: 'failed' } },
      ]),
      a,
    );
    const detail = (label: string) => row(label).querySelector('.task-row-detail')?.textContent;
    expect([detail('e'), detail('x'), detail('n')]).toEqual(['spawn ENOENT', 'Task exited with code 3.', 'Task failed.']);
    expect(row('e').querySelector('.task-row-detail')?.className).toContain('task-row-error');
    fireEvent.click(screen.getByRole('button', { name: 'View log for e' }));
    await waitFor(() => expect(a.showTaskLog).toHaveBeenCalledWith('/work/demo', 'e'));
    expect(a.closeTaskPopover).toHaveBeenCalledTimes(1);
    expect(a.runProjectTask).not.toHaveBeenCalled();
    expect(row('e').querySelector('.task-row-action')?.getAttribute('title')).toBe('Retry e');
  });

  it('a click on a row with a run opens its log, without a run it starts it', async () => {
    const a = actions();
    body(
      project([
        { label: 'ran', run: { state: 'exited', exitCode: 0 } },
        { label: 'new', projectPath: '/work/other' },
      ]),
      a,
    );
    fireEvent.click(row('ran'));
    await waitFor(() => expect(a.showTaskLog).toHaveBeenCalledWith('/work/demo', 'ran'));
    expect(a.closeTaskPopover).toHaveBeenCalledTimes(1);
    fireEvent.click(row('new'));
    await waitFor(() => expect(a.runProjectTask).toHaveBeenCalledWith('/work/other', 'new', { showLog: false }));
  });

  it('an unsupported row does nothing, and its button is disabled', () => {
    const a = actions();
    body(project([{ label: 'u', supported: false }]), a);
    const r = row('u');
    expect(r.className).toContain('unsupported');
    expect(r.tabIndex).toBe(-1);
    fireEvent.click(r);
    expect(a.runProjectTask).not.toHaveBeenCalled();
    expect(a.showTaskLog).not.toHaveBeenCalled();
    expect(must(r.querySelector<HTMLButtonElement>('.task-row-action')).disabled).toBe(true);
  });

  it('the action button runs a new task, restarts a finished one and stops a running one', async () => {
    const a = actions();
    body(project([{ label: 'new' }, { label: 'done', run: { state: 'exited', exitCode: 0 } }, { label: 'live', run: { state: 'running', running: true } }]), a);
    fireEvent.click(screen.getByTitle('Run new'));
    await waitFor(() => expect(a.runProjectTask).toHaveBeenCalledWith('/work/demo', 'new', { showLog: false }));
    fireEvent.click(screen.getByTitle('Run done'));
    await waitFor(() => expect(a.restartProjectTask).toHaveBeenCalledWith('/work/demo', 'done', { showLog: false }));
    fireEvent.click(screen.getByTitle('Stop live'));
    await waitFor(() => expect(stopTask).toHaveBeenCalledWith('/work/demo', 'live'));
    expect(a.closeTaskPopover).not.toHaveBeenCalled();
  });

  it('a running row has a Restart button that disables itself', async () => {
    const a = actions();
    body(project([{ label: 'live', run: { state: 'running', running: true } }]), a);
    const restart = screen.getByTitle<HTMLButtonElement>('Restart live');
    fireEvent.click(restart);
    await waitFor(() => expect(a.restartProjectTask).toHaveBeenCalledWith('/work/demo', 'live', { showLog: false }));
    expect(restart.disabled).toBe(true);
    expect(row('live').querySelector('.task-row-state')?.textContent).toBe('Running');
  });
});
