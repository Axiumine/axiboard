// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs what a widget asks for: one table from the name of an action (shared/src/overview/types.ts) to what the app does.
// The ones that open something are in action-openers.ts; here are the ones that change something.
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Action } from '../../../../shared/src/overview/types';
import { hasActive } from '../../../../shared/src/plan-entries';
import type { TabWindowAction } from '../../../common/ipc/overview-api';
import { fieldsOf, textIn } from '../../../common/unknown-values';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { changePlan, loadProjectPlan, type PlanOp } from '../project-page/plan-model';
import { projectWindow } from '../project-page/project-window';
import { call } from '../project-page/shell-page';
import type { ShellProject } from '../project-page/shell-state';
import { selectProject } from '../projects/drawers-render';
import { applyTaskRun, showTaskLog } from '../task-runner/task-runner';
import { OPENERS } from './action-openers';
import { done, Gone, hereNow, Left, type Handlers, type Run } from './action-run';
import { ACTIVITY_ACTIONS } from './activity-actions';
import { leaveOverview } from './edit/leave';
import { askEdit } from './edit/open-edits';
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

const CHANGES = {
  'set-plan-item': tick,
  'add-todo': ({ text }, { project }) => changePlanHere(project, { op: 'add_todo', text }),
  task: runTask,
  'answer-confirmation': async ({ id, yes }, { sources, project }) => {
    const { ok } = await window.api.answerConfirmation(id, yes);
    if (!ok) throw new Gone('This question is no longer open.');
    await readSourcesAgain(project.id, sources);
  },
  'answer-permission': async ({ sessionId, callId, yes }, { sources, project }) => {
    const answer = await window.api.answerPermission(sessionId, callId, yes);
    if ('error' in answer) throw new Gone(answer.error);
    await readSourcesAgain(project.id, sources);
  },
  queue: changeQueue,
  factory: async ({ do: what, jobId }, { project, sources }) => {
    if (what !== 'approve-spec') done(await window.api.factoryAction(project.id, { op: 'pause', on: what === 'pause' }));
    else if (jobId) done(await window.api.factoryAction(project.id, { op: 'job', jobId, action: { op: 'approve-spec' } }));
    else throw new Error('This job is no longer there.');
    await readSourcesAgain(project.id, sources);
  },
  'bring-back': async ({ id }) => {
    done(await window.api.setSessionLater(id, null));
  },
  'undo-change': async ({ sessionId, changeId }) => {
    done(await window.api.undoSessionChange(sessionId, changeId));
  },
  'read-again': ({ sources }, { project }) => readSourcesAgain(project.id, sources),
} satisfies Partial<Handlers>;

const HANDLERS: Handlers = { ...OPENERS, ...CHANGES, ...SETTINGS_ACTIONS, ...ACTIVITY_ACTIONS, ...KNOWLEDGE_ACTIONS };

/** Has an action done by the handler of its name, which takes that action. */
const handle = <O extends Action['op']>(op: O, action: Extract<Action, { op: O }>, run: Run): unknown => HANDLERS[op](action, run);

/** Does what a widget asks. It never rejects: false when it was not done, after telling the user why, if they are still there for what was to open. */
export async function runAction(project: ShellProject, action: Action, { anchor, confirm, sources }: ActionOrigin): Promise<boolean> {
  if (confirm && !confirmOnTarget(confirm)) return false;
  try {
    await handle(action.op, action, { project, action, anchor, sources, isHere: hereNow() });
    return true;
  } catch (error) {
    if (error instanceof Left) return false;
    alertOnTarget(textIn(error));
    if (error instanceof Gone) await readSourcesAgain(project.id, sources);
    return false;
  }
}

/** Does here what the Overview in another window asked for. The question before it was asked there. */
async function runFor(project: ShellProject | null | undefined, action: Action, sources: readonly SourceName[]): Promise<void> {
  if (!project) alertOnTarget('This project is not in Axiboard any more.');
  else await runAction(project, action, { anchor: document.body, confirm: undefined, sources });
}

/** Does what another window of the project asked for: this window is the one with the tab it is about. */
export async function runForOverview(action: TabWindowAction, sources: readonly SourceName[]): Promise<void> {
  // Not the Overview's: a session or a file to show (views/session-map/show-here.ts).
  if (action.op === 'show-here') return;
  const project = call.findTreeProject(projectWindow()?.projectId);
  if (action.op !== 'edit-overview') await runFor(project, action, sources);
  else if (project) askEdit(project.id);
}

/** Does in the main window what the Overview in its own window asked of the sessions, on their project (project-window.ts, PROJECT_WINDOW_RUN). */
export async function runSessionsAction(projectId: string, action: Action, sources: readonly SourceName[]): Promise<void> {
  // An Overview that is composed here may be saved first.
  if (!(await leaveOverview())) return;
  const project = call.findTreeProject(projectId);
  if (project && call.selectedProject()?.id !== projectId) selectProject(projectId, { tab: 'overview' });
  await runFor(project, action, sources);
}
