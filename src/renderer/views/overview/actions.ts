// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs what a widget asks for: one table from the name of an action (shared/src/overview/types.ts) to what the app does.
// The ones that open something are in action-openers.ts; here are the ones that change something.
//
// The table has no handler yet for the actions that no widget there is asks for: they come with their widgets.
import type { Action } from '../../../../shared/src/overview/types';
import { textIn } from '../../../common/unknown-values';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { changePlan, type PlanOp } from '../project-page/plan-model';
import type { ShellProject } from '../project-page/shell-state';
import { applyTaskRun, restartProjectTask, showTaskLog } from '../task-runner/task-runner';
import { OPENERS } from './action-openers';
import { done, Gone, type Handlers, type Run } from './action-run';
import type { ActionOrigin } from './grid-deps';
import { readSourcesAgain } from './use-sources';

/** The answer is on screen when it ends, so that a box ticked here does not go back for a moment. */
async function changePlanHere(project: ShellProject, op: PlanOp): Promise<void> {
  const error = await changePlan(project, [op]);
  if (error) throw new Error(error);
  await readSourcesAgain(project.id, ['plan']);
}

async function runTask({ do: what, folder, name }: Extract<Action, { op: 'task' }>): Promise<void> {
  if (what === 'log') return showTaskLog(folder, name);
  if (what === 'restart') return restartProjectTask(folder, name, { showLog: false });
  if (what === 'stop') done(await window.api.stopTask(folder, name), 'The task did not stop.');
  const run = await (what === 'stop' ? window.api.getTaskRun(folder, name) : window.api.startTask(folder, name));
  applyTaskRun(run);
  if (what === 'start' && run?.error && !run.running) throw new Error(run.error);
}

const CHANGES: Handlers = {
  'set-plan-item': ({ id, done: isDone }, { project }) => changePlanHere(project, { op: 'set_done', id, done: isDone }),
  'add-todo': ({ text }, { project }) => changePlanHere(project, { op: 'add_todo', text }),
  'task': runTask,
  'answer-confirmation': async ({ id, yes }, { sources, project }) => {
    const { ok } = await window.api.answerConfirmation(id, yes);
    if (!ok) throw new Gone('This question is no longer open.');
    await readSourcesAgain(project.id, sources);
  },
  'queue': async ({ do: what, entryId }, { project }) => { done(await window.api.mergeQueueAction(project.id, { op: what, entryId })); },
  'factory': async ({ do: what, jobId }, { project }) => {
    if (what !== 'approve-spec') done(await window.api.factoryAction(project.id, { op: 'pause', on: what === 'pause' }));
    else if (jobId) done(await window.api.factoryAction(project.id, { op: 'job', jobId, action: { op: 'approve-spec' } }));
    else throw new Error('This job is no longer there.');
  },
  'bring-back': async ({ id }) => { done(await window.api.setSessionLater(id, null)); },
  'undo-change': async ({ sessionId, changeId }) => { done(await window.api.undoSessionChange(sessionId, changeId)); },
  'read-again': ({ sources }, { project }) => readSourcesAgain(project.id, sources),
};

const HANDLERS: Handlers = { ...OPENERS, ...CHANGES };

/** The handler of an action, which takes that action: the table says so by name. */
const handlerOf = (action: Action): ((action: Action, run: Run) => unknown) | undefined =>
  HANDLERS[action.op] as ((action: Action, run: Run) => unknown) | undefined;

/** Does what a widget asks. It never rejects: false when it was not done, after telling the user why. */
export async function runAction(project: ShellProject, action: Action, { anchor, confirm, sources }: ActionOrigin): Promise<boolean> {
  if (confirm && !confirmOnTarget(confirm)) return false;
  const handler = handlerOf(action);
  if (!handler) {
    alertOnTarget('This cannot be opened from here yet.');
    return false;
  }
  try {
    await handler(action, { project, anchor, sources });
    return true;
  } catch (error) {
    alertOnTarget(textIn(error));
    if (error instanceof Gone) await readSourcesAgain(project.id, sources);
    return false;
  }
}
