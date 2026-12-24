// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs what a widget asks for: one table from the name of an action (shared/src/overview/types.ts) to what the app does.
// The ones that open something are in action-openers.ts; here are the ones that change something.
//
// The table has no handler yet for the actions that no widget there is asks for: they come with their widgets.
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Action } from '../../../../shared/src/overview/types';
import { hasActive } from '../../../../shared/src/plan-entries';
import { fieldsOf, textIn } from '../../../common/unknown-values';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { changePlan, loadProjectPlan, type PlanOp } from '../project-page/plan-model';
import { projectWindow } from '../project-page/project-window';
import { call } from '../project-page/shell-page';
import type { ShellProject } from '../project-page/shell-state';
import { applyTaskRun, showTaskLog } from '../task-runner/task-runner';
import { OPENERS } from './action-openers';
import { done, Gone, type Handlers, type Run } from './action-run';
import { ACTIVITY_ACTIONS } from './activity-actions';
import type { ActionOrigin } from './grid-deps';
import { KNOWLEDGE_ACTIONS } from './knowledge-actions';
import { SETTINGS_ACTIONS } from './settings-actions';
import { readSourcesAgain } from './use-sources';

/** The answer is on screen when it ends, so that a box ticked here does not go back for a moment. */
async function changePlanHere(project: ShellProject, op: PlanOp): Promise<void> {
  const error = await changePlan(project, [op]);
  if (error) throw new Error(error);
  await readSourcesAgain(project.id, ['plan']);
}

/** An item another session deleted, or finished with its phase, cannot be ticked: the plan on screen is an old one. */
async function tick({ id, done: isDone }: Extract<Action, { op: 'set-plan-item' }>, { project }: Run): Promise<void> {
  try {
    await changePlanHere(project, { op: 'set_done', id, done: isDone });
  } catch (error) {
    const { data } = await loadProjectPlan(project);
    throw data && !hasActive(data, id) ? new Gone('This item is no longer in the plan.') : error;
  }
}

/** The answer about the run on screen; it throws when that is over, and another one may have taken its place. */
function ofShownRun<T>(answer: T): T {
  if (fieldsOf(answer).code === 'other-run') throw new Gone('This run has already ended.');
  return answer;
}

async function runTask(action: Extract<Action, { op: 'task' }>): Promise<void> {
  const { folder, name } = action;
  if (action.do === 'log') return showTaskLog(folder, name);
  if (action.do === 'stop') {
    done(ofShownRun(await window.api.stopTask(folder, name, action.startedAt)), 'The task did not stop.');
    applyTaskRun(await window.api.getTaskRun(folder, name));
    return;
  }
  const run = action.do === 'restart' ? ofShownRun(await window.api.restartTask(folder, name, action.startedAt)) : await window.api.startTask(folder, name);
  applyTaskRun(run);
  if (!run || (run.error && !run.running)) throw new Error(run?.error || 'The task did not start.');
}

/** The button stays busy until the queue is read again. One it refuses was drawn before the commit went on, or was taken up. */
async function changeQueue({ do: what, entryId }: Extract<Action, { op: 'queue' }>, { project, sources }: Run): Promise<void> {
  const answer = await window.api.mergeQueueAction(project.id, { op: what, entryId });
  if ('error' in answer) throw new Gone(answer.error);
  await readSourcesAgain(project.id, sources);
}

const CHANGES: Handlers = {
  'set-plan-item': tick,
  'add-todo': ({ text }, { project }) => changePlanHere(project, { op: 'add_todo', text }),
  'task': runTask,
  'answer-confirmation': async ({ id, yes }, { sources, project }) => {
    const { ok } = await window.api.answerConfirmation(id, yes);
    if (!ok) throw new Gone('This question is no longer open.');
    await readSourcesAgain(project.id, sources);
  },
  'queue': changeQueue,
  'factory': async ({ do: what, jobId }, { project, sources }) => {
    if (what !== 'approve-spec') done(await window.api.factoryAction(project.id, { op: 'pause', on: what === 'pause' }));
    else if (jobId) done(await window.api.factoryAction(project.id, { op: 'job', jobId, action: { op: 'approve-spec' } }));
    else throw new Error('This job is no longer there.');
    await readSourcesAgain(project.id, sources);
  },
  'bring-back': async ({ id }) => { done(await window.api.setSessionLater(id, null)); },
  'undo-change': async ({ sessionId, changeId }) => { done(await window.api.undoSessionChange(sessionId, changeId)); },
  'read-again': ({ sources }, { project }) => readSourcesAgain(project.id, sources),
};

const HANDLERS: Handlers = { ...OPENERS, ...CHANGES, ...SETTINGS_ACTIONS, ...ACTIVITY_ACTIONS, ...KNOWLEDGE_ACTIONS };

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
    await handler(action, { project, action, anchor, sources });
    return true;
  } catch (error) {
    alertOnTarget(textIn(error));
    if (error instanceof Gone) await readSourcesAgain(project.id, sources);
    return false;
  }
}

/** Does what the Overview in another window asked for: this window is the one with the tab it is about. The question before it was asked there. */
export async function runForOverview(action: Action, sources: readonly SourceName[]): Promise<void> {
  const project = call.findTreeProject(projectWindow()?.projectId);
  if (project) await runAction(project, action, { anchor: document.body, confirm: undefined, sources });
}
