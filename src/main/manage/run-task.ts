// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// run_task: a project's task started, restarted or stopped. A task runs in the
// user's login shell, outside any sandbox, and an agent can write tasks.json:
// so the user is shown the very command that will run and says yes to it, and
// it runs only while it is still that one.

import { fieldsOf, messageIn } from '../../common/unknown-values';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { Caller } from '../session-control-read';
import { resolveTaskGraph, type NormalizedTask, type TaskGraphNode } from '../task-config';
import type { AskUser } from './ask-user';
import type { NewChange } from './change-log';
import { refusedBy } from './channel-answer';
import { argument, quoted, visible } from './confirm-text';
import type { ManageSources } from './manage-types';
import type { InFolders, TaskFolders, TaskPlace } from './task-folders';

export interface RunTaskDeps {
  app: Pick<ManageSources, 'ask' | 'tasksIn' | 'runningTasks' | 'killTask'>;
  taskFolders: TaskFolders;
  askUser: AskUser;
  record: (callerId: string, change: Omit<NewChange, 'sessionId' | 'projectId'>) => number;
  refuse: (message: string) => never;
  /** How long a restart waits for the task to end, before it ends its processes and once more after. */
  stopMs?: number;
  pollMs?: number;
}

type Op = 'start' | 'restart' | 'stop';
export type RunTaskArgs = TaskPlace & { op: Op; label: string };
type Found = InFolders & { folder: string };

const STOP_MS = 10_000;
const POLL_MS = 100;
const CHANGED = 'The task changed after the user was asked, so it was not run. Call again to show the user what it is now.';
const STILL_RUNNING = 'The task did not stop, so it was not started again.';
const RUNS_ALREADY = 'It runs already.';
const VERBS: Record<'start' | 'restart', string> = { start: 'Start', restart: 'Restart' };

/**
 * What starting a task runs: itself, or, for one that only runs others, each of
 * those and itself. The task manager runs no dependency of a task with a command.
 */
function tasksOf({ task, dependencies }: TaskGraphNode): NormalizedTask[] {
  return task.type === 'compound' ? [...new Set([...dependencies.flatMap(tasksOf), task])] : [task];
}

/** All that decides what runs. */
const runsAs = (tasks: NormalizedTask[]): string => JSON.stringify(tasks.map(({ label, type, executable, args, useShell, cwd, env, dependsOn, dependsOrder, isBackground }) => ({ label, type, executable, args, useShell, cwd, env, dependsOn, dependsOrder, isBackground })));

/** The variables a task sets, in full; of those read from an env file, the names only: they are secrets. */
function variablesOf({ label, env, envFile }: NormalizedTask): ConfirmationDetail[] {
  const name = quoted(label);
  const secret = new Set(envFile?.names);
  const set = Object.entries(env)
    .filter(([key]) => !secret.has(key))
    .map(([key, value]) => (value === null ? `${key} is removed` : `${key}=${value}`));
  return [...(set.length ? [{ label: `${name} sets the variables`, value: visible(set.join('\n')) }] : []), ...(envFile ? [{ label: `${name} sets from its env file, values not shown`, value: visible(`${envFile.names.join(', ')}\n${envFile.path}`) }] : [])];
}

function detailsOf(task: NormalizedTask): ConfirmationDetail[] {
  const { label, executable, args = [], cwd, dependsOn, dependsOrder } = task;
  const name = quoted(label);
  const how = dependsOrder === 'sequence' ? 'one after the other' : 'together';
  const order = dependsOn.length > 1 ? ` (${how})` : '';
  const after = dependsOn.length ? [{ label: `${name} runs first${order}`, value: dependsOn.map(quoted).join(', ') }] : [];
  if (executable === undefined) return after;
  return [{ label: `${name} runs the command`, value: [visible(executable), ...args.map(argument)].join(' ') }, { label: `${name} runs in`, value: visible(cwd) }, ...variablesOf(task)];
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** As the task manager has it now. */
async function stateOf(app: RunTaskDeps['app'], folder: string, label: string): Promise<string> {
  const { state } = fieldsOf(await app.ask('get-task-run', folder, label));
  return typeof state === 'string' ? state : 'not started';
}

class RunTask {
  private readonly deps: RunTaskDeps;

  constructor(deps: RunTaskDeps) {
    this.deps = deps;
  }

  private read(folder: string, label: string): NormalizedTask[] {
    try {
      return tasksOf(resolveTaskGraph(this.deps.app.tasksIn(folder), label));
    } catch (err) {
      return this.deps.refuse(String(messageIn(err)));
    }
  }

  private async ended(folder: string, label: string): Promise<boolean> {
    const { app, stopMs = STOP_MS, pollMs = POLL_MS } = this.deps;
    for (let waited = 0; ; waited += pollMs) {
      if ((await stateOf(app, folder, label)) !== 'running') return true;
      if (waited >= stopMs) return false;
      await sleep(pollMs);
    }
  }

  /** As the Stop button, then, for a program that does not end, its processes are ended. */
  private async stopForRestart(folder: string, label: string): Promise<void> {
    const { app, refuse } = this.deps;
    await refusedBy(app.ask, 'stop-task', folder, label);
    if (await this.ended(folder, label)) return;
    const running = app.runningTasks().find((task) => task.projectPath === folder && task.label === label);
    if (running?.pid) app.killTask(running.pid);
    if (!(await this.ended(folder, label))) refuse(STILL_RUNNING);
  }

  private log(caller: Caller, op: Op, { project }: Found, label: string): number {
    return this.deps.record(caller.id, {
      tool: 'run_task',
      op: `${op}_task`,
      targetType: 'task',
      targetId: label,
      targetProjectId: project.id,
      before: {},
      after: { name: label },
      confirmed: op !== 'stop',
    });
  }

  private async stop(caller: Caller, found: Found, label: string) {
    const { app, refuse } = this.deps;
    const error = await refusedBy(app.ask, 'stop-task', found.folder, label);
    if (error) refuse(error);
    return { folder: found.folder, label, state: await stateOf(app, found.folder, label), changeId: this.log(caller, 'stop', found, label) };
  }

  private async run(caller: Caller, found: Found, { op, label }: { op: 'start' | 'restart'; label: string }, signal?: AbortSignal) {
    const { app, askUser, refuse } = this.deps;
    const { folder, project } = found;
    const tasks = this.read(folder, label);
    const shown = runsAs(tasks);
    const unchanged = () => {
      if (runsAs(this.read(folder, label)) !== shown) refuse(CHANGED);
    };
    const details = [{ label: 'Project', value: quoted(project.name) }, { label: 'Folder', value: visible(folder) }, ...tasks.flatMap(detailsOf)];
    await askUser(caller, { tool: 'run_task', title: `${VERBS[op]} the task ${quoted(label)}`, details }, signal);
    if ((await stateOf(app, folder, label)) === 'running') {
      // Started by someone else while the user was asked: a yes to a start stops nothing.
      if (op === 'start') return { folder, label, state: 'running', note: RUNS_ALREADY };
      unchanged();
      await this.stopForRestart(folder, label);
    }
    // Nothing is awaited from this last look to the start, which reads tasks.json again as it is called.
    unchanged();
    const started = fieldsOf(await app.ask('start-task', folder, label));
    const error = text(started.error) ? { error: text(started.error) } : {};
    return { folder, label, state: text(started.state), ...error, changeId: this.log(caller, op, found, label) };
  }

  async call(caller: Caller, args: RunTaskArgs, signal?: AbortSignal) {
    const { op, label } = args;
    const found = await this.deps.taskFolders.folderOf(caller, args, label);
    if (op === 'stop') return this.stop(caller, found, label);
    if (op === 'start' && (await stateOf(this.deps.app, found.folder, label)) === 'running') return { folder: found.folder, label, state: 'running', note: RUNS_ALREADY };
    return this.run(caller, found, { op, label }, signal);
  }
}

export function createRunTask(deps: RunTaskDeps) {
  const task = new RunTask(deps);
  return (caller: Caller, args: RunTaskArgs, signal?: AbortSignal) => task.call(caller, args, signal);
}
