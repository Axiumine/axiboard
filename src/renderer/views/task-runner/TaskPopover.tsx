// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The body of the task popover (.task-popover): the header with Stop all, the
// error or empty note, or the task rows. The same DOM the classic script built
// with createElement. The popover element itself, its position and its
// dismissal stay in task-runner.ts; every render replaces all the nodes (the
// caller gives a new `key` each time), as replaceChildren did, so a button
// disabled by a click is a new, enabled one at the next render.
import { pathBasename } from '../projects/helpers';
import type { MouseEvent, ReactElement } from 'react';
import { runningTaskCount, taskStateText } from './model';
import type { ProjectTask, TaskProject } from './model';

// pathBasename: views/projects/helpers.ts (once a page global of utils.js / projects-view.js), read when a row is drawn.

/** What the popover's buttons do (task-runner.ts). */
export interface PopoverActions {
  closeTaskPopover(): void;
  showTaskLog(projectPath: string, label: string): Promise<void>;
  runProjectTask(projectPath: string, label: string, options: { showLog: boolean }): Promise<void>;
  restartProjectTask(projectPath: string, label: string, options: { showLog: boolean }): Promise<unknown>;
}

const STOP_ICON = '<svg width="9" height="9" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg><span>Stop all</span>';
const STOP_ROW_ICON = '<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>';
const PLAY_ROW_ICON = '<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.8a1 1 0 0 1 1.52-.85l8 5.2a1 1 0 0 1 0 1.7l-8 5.2A1 1 0 0 1 4 13.2V2.8Z"/></svg>';
const RESTART_ICON = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8.1 8.1 0 1 0 2 5.3"/><path d="M20 4v7h-7"/></svg>';

async function stopAll(event: MouseEvent<HTMLButtonElement>, project: TaskProject): Promise<void> {
  event.stopPropagation();
  event.currentTarget.disabled = true;
  for (const p of project.projectPaths || [project.projectPath]) {
    await window.api.stopAllTasks(p);
  }
}

function StopAll({ project, runningCount }: Readonly<{ project: TaskProject; runningCount: number }>): ReactElement {
  return (
    <button
      className="task-popover-stop-all"
      title={`Stop all ${runningCount} running task${runningCount === 1 ? '' : 's'}`}
      dangerouslySetInnerHTML={{ __html: STOP_ICON }}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        void stopAll(event, project);
      }}
    />
  );
}

interface RowActionProps {
  readonly task: ProjectTask;
  readonly taskPath: string;
  readonly actions: PopoverActions;
}

async function viewLog(event: MouseEvent<HTMLButtonElement>, { task, taskPath, actions }: RowActionProps): Promise<void> {
  event.stopPropagation();
  actions.closeTaskPopover();
  await actions.showTaskLog(taskPath, task.label);
}

/** A failed task's way to its log. */
function ViewLog(row: RowActionProps): ReactElement {
  return (
    <button
      type="button"
      className="task-row-log"
      aria-label={`View log for ${row.task.label}`}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        void viewLog(event, row);
      }}
    >
      View log
    </button>
  );
}

async function restart(event: MouseEvent<HTMLButtonElement>, { task, taskPath, actions }: RowActionProps): Promise<void> {
  event.stopPropagation();
  event.currentTarget.disabled = true;
  await actions.restartProjectTask(taskPath, task.label, { showLog: false });
}

/** A running server gets restart beside stop, the same pair as the log header. */
function Restart(row: RowActionProps): ReactElement {
  return (
    <button
      className="task-row-action restart"
      title={`Restart ${row.task.label}`}
      dangerouslySetInnerHTML={{ __html: RESTART_ICON }}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        void restart(event, row);
      }}
    />
  );
}

/** Start, restart and stop all keep the menu open: the row's state column is the feedback. The log is a click on the name away. */
async function runOrStop(event: MouseEvent<HTMLButtonElement>, { task, taskPath, actions }: RowActionProps): Promise<void> {
  event.stopPropagation();
  if (task.run?.running) {
    await window.api.stopTask(taskPath, task.label);
  } else if (task.run) {
    await actions.restartProjectTask(taskPath, task.label, { showLog: false });
  } else {
    await actions.runProjectTask(taskPath, task.label, { showLog: false });
  }
}

/** The row's run, retry or stop button. */
function RunOrStop(row: RowActionProps): ReactElement {
  const { task } = row;
  const running = !!task.run?.running;
  const verb = task.run?.state === 'failed' ? 'Retry' : 'Run';
  return (
    <button
      className={`task-row-action${running ? ' stop' : ''}`}
      title={running ? `Stop ${task.label}` : `${verb} ${task.label}`}
      disabled={task.supported === false}
      dangerouslySetInnerHTML={{ __html: running ? STOP_ROW_ICON : PLAY_ROW_ICON }}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        void runOrStop(event, row);
      }}
    />
  );
}

/** Under the task's name: why it failed, or what it is. */
function rowDetail(task: ProjectTask, failed: boolean): string | undefined {
  const run = task.run;
  if (failed) return run?.error || (run?.exitCode != null ? `Task exited with code ${run.exitCode}.` : 'Task failed.');
  return task.error || task.detail || (task.type === 'compound' ? 'Compound task' : task.type);
}

/** A click on a row: the log of a task that ran, a start for one that did not. */
async function openRow({ task, taskPath, actions }: RowActionProps): Promise<void> {
  if (task.supported === false) return;
  if (task.run) {
    actions.closeTaskPopover();
    await actions.showTaskLog(taskPath, task.label);
  } else {
    await actions.runProjectTask(taskPath, task.label, { showLog: false });
  }
}

function TaskRow({ task, project, actions }: Readonly<{ task: ProjectTask; project: TaskProject; actions: PopoverActions }>): ReactElement {
  // A project's menu combines several folders; each task remembers its own.
  const taskPath = task.projectPath || project.projectPath;
  const unsupported = task.supported === false;
  const state = task.run?.state || '';
  const failed = state === 'failed';
  const action = { task, taskPath, actions };
  return (
    <div
      className={`task-popover-row${unsupported ? ' unsupported' : ''}`}
      role="button"
      tabIndex={unsupported ? -1 : 0}
      data-task-label={task.label}
      onClick={() => {
        void openRow(action);
      }}
    >
      <span className="task-row-copy">
        <span className="task-row-name">{task.label}</span>
        <span className={`task-row-detail${failed ? ' task-row-error' : ''}`}>{rowDetail(task, failed)}</span>
        {failed && <ViewLog {...action} />}
      </span>
      <span className={`task-row-state ${state}`}>{taskStateText(task.run)}</span>
      {!!task.run?.running && <Restart {...action} />}
      <RunOrStop {...action} />
    </div>
  );
}

/** The popover's children for a project. */
export function TaskPopoverBody({ project, actions }: Readonly<{ project: TaskProject; actions: PopoverActions }>): ReactElement {
  const runningCount = runningTaskCount(project);
  const tasks = project.tasks || [];
  const header = (
    <div className="task-popover-header">
      <span>{project.taskError ? 'Task configuration error' : 'Project tasks'}</span>
      {!project.taskError && runningCount > 0 && <StopAll project={project} runningCount={runningCount} />}
    </div>
  );

  if (project.taskError) {
    return (
      <>
        {header}
        <div className="task-popover-error">{project.taskError}</div>
      </>
    );
  }
  if (!tasks.length) {
    return (
      <>
        {header}
        <div className="task-popover-empty">{project.hasTaskFile ? 'No tasks are configured in .vscode/tasks.json.' : 'Create a .vscode/tasks.json to get started.'}</div>
      </>
    );
  }

  const children: ReactElement[] = [];
  let lastGroup: string | null = null;
  tasks.forEach((task, index) => {
    const taskPath = task.projectPath || project.projectPath;
    const source = task.taskSource;
    if ((task.groupLabel || source?.inherited) && taskPath !== lastGroup) {
      children.push(
        <div className="task-popover-group" key={`group-${index}`}>
          {task.groupLabel || pathBasename(taskPath)}
          {source?.inherited && <div className="task-popover-inherited" title={String(source.filePath)}>{`Inherited from ${pathBasename(String(source.parentPath))}`}</div>}
        </div>,
      );
      lastGroup = taskPath;
    }
    children.push(<TaskRow key={`task-${index}`} task={task} project={project} actions={actions} />);
  });
  return (
    <>
      {header}
      {children}
    </>
  );
}
