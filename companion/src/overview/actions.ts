// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { REVIEW_CONFIRM } from '@/activity/model';
import { factoryAction } from '@/factory/queries';
import { knowledgeAction } from '@/knowledge/queries';
import type { ProjectPlan } from '@/projects/model';
import { act } from '@/projects/queries';
import { ConnectionError } from '@/remote/client';
import { isWorking, restartSession, SessionOver } from '@/sessions/restart';
import { request } from '@/store/connection';
import type { Action } from '@axiboard/shared/overview/types';
import { hasActive } from '@axiboard/shared/plan-entries';
import { RESTART_QUESTION } from '@axiboard/shared/overview/widgets/preload';
import type { PlanChange } from '@axiboard/shared/remote/dto';
import { OPENERS } from './action-openers';
import { Gone, type ActionOrigin, type Handlers, type OverviewPage, type Run } from './action-run';
import { failureText } from './failure-text';
import { readSourcesAgain } from './queries';

// Runs what a widget asks for: one table from the name of an action (shared/src/overview/types.ts) to what the app does.
// The ones that open something are in action-openers.ts; here are the ones that change something.

/** A task may take its time to stop. */
const TASK_TIMEOUT_MS = 60_000;
/** A retry or a fixer writes in the repository (merge-queue/queries.ts). */
const QUEUE_TIMEOUT_MS = 120_000;

/** The answer is on screen when it ends, so that a box ticked here does not go back for a moment. */
async function changePlan({ page }: Run, change: PlanChange): Promise<void> {
  await act('apply-plan-ops', [page.project.id, [change]]);
  await readSourcesAgain(page.project.id, ['plan']);
}

/** An item another session deleted, or finished with its phase, cannot be ticked: the plan on screen is an old one. */
async function tick({ id, done }: Extract<Action, { op: 'set-plan-item' }>, run: Run): Promise<void> {
  try {
    await changePlan(run, { op: 'set_done', id, done });
  } catch (error) {
    const data = await act<ProjectPlan>('get-project-plan', [run.page.project.id]).catch(() => null);
    throw data && !hasActive(data, id) ? new Gone('This item is no longer in the plan.') : error;
  }
}

type TaskAnswer = { ok?: boolean; running?: boolean; error?: string; code?: string } | null;

/** Stop and Restart are about the run on screen: when it is over, another one may have taken its place. */
async function runTask(action: Extract<Action, { op: 'task' }>): Promise<void> {
  const { folder, name } = action;
  if (action.do === 'log') {
    router.push({ pathname: '/task-log', params: { projectPath: folder, label: name } });
    return;
  }
  const options = { timeoutMs: TASK_TIMEOUT_MS };
  const answer = action.do === 'stop' || action.do === 'restart' ? await request<TaskAnswer>(`${action.do}-task`, [folder, name, action.startedAt], options) : await request<TaskAnswer>('start-task', [folder, name], options);
  if (answer?.code === 'other-run') throw new Gone('This run has already ended.');
  if (!answer || (answer.error && !answer.running)) throw new Error(answer?.error || (action.do === 'stop' ? 'The task did not stop.' : 'The task did not start.'));
}

/** The question for one that works was asked at the press; here is for one that began to work since its row was drawn. */
async function restart({ id, busy }: Extract<Action, { op: 'restart-session' }>, { page, sources }: Run): Promise<void> {
  if (!busy && isWorking(id) && !(await isWanted({ title: RESTART_QUESTION, message: '', yes: 'Restart' }))) return;
  try {
    await restartSession(page.project, id);
  } catch (error) {
    throw error instanceof SessionOver ? new Gone(error.message) : error;
  }
  await readSourcesAgain(page.project.id, sources);
}

/** The button stays busy until the queue is read again. One the computer refuses was drawn before the commit went on, or was taken up. */
async function changeQueue({ do: what, entryId }: Extract<Action, { op: 'queue' }>, { page, sources }: Run): Promise<void> {
  try {
    await act('merge-queue-action', [page.project.id, { op: what, entryId }], { timeoutMs: QUEUE_TIMEOUT_MS });
  } catch (error) {
    throw error instanceof ConnectionError ? error : new Gone(failureText(error));
  }
  await readSourcesAgain(page.project.id, sources);
}

const CHANGES = {
  'restart-session': restart,
  'set-plan-item': tick,
  'add-todo': ({ text }, run) => changePlan(run, { op: 'add_todo', text }),
  task: runTask,
  'answer-confirmation': async ({ id, yes }, { page, sources }) => {
    const { ok } = await request('answer-confirmation', [id, yes]);
    if (!ok) throw new Gone('This question is no longer open.');
    await readSourcesAgain(page.project.id, sources);
  },
  'answer-permission': async ({ sessionId, callId, yes }, { page, sources }) => {
    const answer = await request('answer-permission', [sessionId, callId, yes]);
    if ('error' in answer) throw new Gone(answer.error);
    await readSourcesAgain(page.project.id, sources);
  },
  queue: changeQueue,
  factory: async ({ do: what, jobId }, { page, sources }) => {
    if (what !== 'approve-spec') await factoryAction(page.project.id, { op: 'pause', on: what === 'pause' });
    else if (jobId) await factoryAction(page.project.id, { op: 'job', jobId, action: { op: 'approve-spec' } });
    else throw new Error('This job is no longer there.');
    await readSourcesAgain(page.project.id, sources);
  },
  // A folder that is being indexed is not indexed twice: the computer gives the job that runs.
  'index-folder': async ({ folder }, { page }) => {
    await knowledgeAction('knowledge-index', [page.project.id, folder, {}]);
    await readSourcesAgain(page.project.id, ['graphs']);
  },
  'bring-back': ({ id }) => act('set-session-later', [id, null]),
  'undo-change': ({ sessionId, changeId }) => act('undo-session-change', [sessionId, changeId]),
  'read-again': ({ sources }, { page }) => readSourcesAgain(page.project.id, sources),
} satisfies Partial<Handlers>;

const HANDLERS: Handlers = { ...OPENERS, ...CHANGES };

/** The handler of an action, which takes that action: the table says so by name. */
const handlerOf = (action: Action) => HANDLERS[action.op] as (action: Action, run: Run) => unknown;

/** The question before an action, its first line as the title. A review asks with the words of the Activity tab. */
function questionOf(action: Action, { confirm, label }: ActionOrigin): { title: string; message: string; yes: string } | null {
  if (confirm) {
    const [title = '', ...rest] = confirm.split('\n');
    return { title, message: rest.join('\n').trim(), yes: label ?? 'OK' };
  }
  return action.op === 'review-activity' ? { ...REVIEW_CONFIRM, yes: REVIEW_CONFIRM.confirm } : null;
}

function isWanted(question: { title: string; message: string; yes: string }): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      question.title,
      question.message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: question.yes, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Does what a widget asks. It never rejects: false when it was not done, after telling the user why. */
export async function runAction(page: OverviewPage, action: Action, origin: ActionOrigin): Promise<boolean> {
  const question = questionOf(action, origin);
  if (question && !(await isWanted(question))) return false;
  try {
    await handlerOf(action)(action, { page, sources: origin.sources });
    return true;
  } catch (error) {
    Alert.alert('That did not work', failureText(error));
    if (error instanceof Gone) await readSourcesAgain(page.project.id, origin.sources);
    return false;
  }
}
