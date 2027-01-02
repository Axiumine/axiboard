// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs what a widget asks for: one table from the name of an action (shared/src/overview/types.ts) to what is done.
// The ones that open something are in openers.ts; here are the ones that change something.
import { REVIEW_CONFIRM } from '@axiboard/shared/activity-rows';
import type { SourceName } from '@axiboard/shared/overview/sources';
import type { Action, RowButton } from '@axiboard/shared/overview/types';
import { active } from '@axiboard/shared/plan-entries';
import { phaseItemPrompt, phasePrompt, todoPrompt } from '@axiboard/shared/plan-prompts';
import type { ProjectPlan } from '@axiboard/shared/remote/dto';
import { act } from '../../ui/act';
import { accepted, attempt } from '../../ui/attempt';
import { VIEW_IDS } from '../links';
import { restartSession } from './restart';
import { OPENERS, type ActionMap, type OpenContext, type OpenOp } from './openers';

export interface ActionContext extends OpenContext {
  /** Reads these sources again, once what they tell has changed. */
  readonly readAgain: (sources: readonly SourceName[]) => Promise<void>;
}

/** Where an action comes from: the question to ask before it, and what its widget reads. */
export interface Origin {
  readonly button?: RowButton | undefined;
  /** What the line asks: a permission allowed from a list of buttons is read once more first. */
  readonly asks?: string | undefined;
  readonly sources: readonly SourceName[];
}

type ChangeOp = Exclude<keyof ActionMap, OpenOp>;
/** A change answers false when it was left: there is nothing to read again. */
type Changes = { [K in ChangeOp]: (action: ActionMap[K], context: ActionContext, origin: Origin) => Promise<unknown> };

async function addTodo({ text }: ActionMap['add-todo'], { shell, projectId }: ActionContext): Promise<boolean> {
  const words = text || (await shell.dialogs.prompt({ title: 'Add a todo', label: 'What is left to do?', verb: 'add' }))?.trim();
  if (!words) return false;
  await act(shell.link, 'apply-plan-ops', projectId, [{ op: 'add_todo', text: words }]);
  return true;
}

/** The words a session is started with on a part of the plan; null when it is not there any more. */
export function planPromptOf(data: ProjectPlan, file: 'plan' | 'todos', id: string): { text: string; prompt: string } | null {
  if (file === 'todos') {
    const todo = active(data.todos).find((one) => one.id === id);
    return todo ? { text: todo.text, prompt: todoPrompt(data, todo) } : null;
  }
  for (const phase of active(data.plan.phases)) {
    const item = phase.items.find((one) => one.id === id);
    if (item) return { text: item.text, prompt: phaseItemPrompt(data, phase, item) };
    if (phase.id === id) return { text: phase.title, prompt: phasePrompt(data, phase) };
  }
  return null;
}

async function startPlanItem({ file, id }: ActionMap['start-plan-item'], { shell, projectId }: ActionContext): Promise<boolean> {
  const found = planPromptOf(accepted(await shell.link.request('get-project-plan', projectId)), file, id);
  if (!found) throw new Error('This item is no longer in the plan.');
  shell.navigation.open(VIEW_IDS.newSession, { projectId, focusOn: { prompt: found.prompt, planFile: file, planText: found.text } });
  return false;
}

async function task(action: ActionMap['task'], { shell, projectId }: ActionContext): Promise<boolean> {
  const { folder, name } = action;
  if (action.do === 'log') {
    shell.navigation.open(VIEW_IDS.taskLog, { projectId, folder, focusOn: { label: name } });
    return false;
  }
  // Stop and Restart are about the run on screen: they say when it started.
  if ('startedAt' in action) await act(shell.link, action.do === 'stop' ? 'stop-task' : 'restart-task', folder, name, action.startedAt);
  else await act(shell.link, 'start-task', folder, name);
  return true;
}

async function factory({ do: what, jobId }: ActionMap['factory'], { shell, projectId }: ActionContext): Promise<void> {
  if (what !== 'approve-spec') await act(shell.link, 'factory-action', projectId, { op: 'pause', on: what === 'pause' });
  else if (jobId) await act(shell.link, 'factory-action', projectId, { op: 'job', jobId, action: { op: 'approve-spec' } });
  else throw new Error('This job is no longer there.');
}

async function review(_: ActionMap['review-activity'], { shell, projectId }: ActionContext): Promise<boolean> {
  const { title, message: text, confirm: yes } = REVIEW_CONFIRM;
  if (!(await shell.dialogs.confirm({ title, text, yes, danger: true }))) return false;
  const { sessionId } = accepted(await shell.link.request('review-activity', projectId), 'The review did not start.');
  shell.navigation.open(VIEW_IDS.session, { projectId, sessionId });
  return true;
}

const CHANGES: Changes = {
  'set-plan-item': async ({ id, done }, { shell, projectId }) => {
    await act(shell.link, 'apply-plan-ops', projectId, [{ op: 'set_done', id, done }]);
  },
  'add-todo': addTodo,
  'start-plan-item': startPlanItem,
  task,
  'answer-confirmation': async ({ id, yes }, { shell }) => {
    const { ok } = await shell.link.request('answer-confirmation', id, yes);
    if (!ok) throw new Error('This question is no longer open.');
  },
  'answer-permission': async ({ sessionId, callId, yes }, { shell }) => {
    const answer = await shell.link.request('answer-permission', sessionId, callId, yes);
    if ('error' in answer) throw new Error(answer.error);
  },
  queue: async ({ do: op, entryId }, { shell, projectId }) => {
    await act(shell.link, 'merge-queue-action', projectId, { op, entryId });
  },
  factory,
  'restart-session': (action, { shell }) => restartSession(shell, action),
  'bring-back': async ({ id }, { shell }) => {
    await act(shell.link, 'set-session-later', id, null);
  },
  'undo-change': async ({ sessionId, changeId }, { shell }) => {
    await act(shell.link, 'undo-session-change', sessionId, changeId);
  },
  'review-activity': review,
  'index-folder': async ({ folder }, { shell, projectId }) => {
    await act(shell.link, 'knowledge-index', projectId, folder, {});
  },
  'read-again': async ({ sources }, { readAgain }) => {
    await readAgain(sources);
    return false;
  },
};

type Handlers = { [K in keyof ActionMap]: (action: ActionMap[K], context: ActionContext, origin: Origin) => unknown };
const HANDLERS: Handlers = { ...OPENERS, ...CHANGES };

/** The handler of an action, which takes that action: the table says so by name. */
const handle = <K extends keyof ActionMap>(op: K, action: ActionMap[K], { context, origin }: { context: ActionContext; origin: Origin }): unknown => HANDLERS[op](action, context, origin);

/** The question before an action, its first line as the title. */
async function isWanted({ shell }: ActionContext, button: RowButton | undefined): Promise<boolean> {
  if (!button?.confirm) return true;
  const [title = '', ...rest] = button.confirm.split('\n');
  return shell.dialogs.confirm({ title, text: rest.join('\n').trim() || title, yes: button.label, danger: true, allows: button.action.op === 'answer-confirmation' || button.action.op === 'answer-permission' });
}

async function perform(context: ActionContext, action: Action, origin: Origin): Promise<void> {
  const done = await handle(action.op, action, { context, origin });
  if (action.op in CHANGES && done !== false) await context.readAgain(origin.sources);
}

/** Does what a widget asks. It never rejects: what did not work is told. */
export async function runAction(context: ActionContext, action: Action, origin: Origin): Promise<void> {
  if (!(await isWanted(context, origin.button))) return;
  await attempt(context.shell.dialogs, () => perform(context, action, origin));
}

/** The list of buttons hides the line: what a permission is for is shown again before its yes. */
const withQuestion = (button: RowButton, asks: string | undefined): RowButton => (button.action.op === 'answer-permission' && button.action.yes ? { ...button, confirm: ['Allow this?', asks].join('\n') } : button);

/** The buttons of a line: the only one is pressed, more are picked from. */
export async function pressButtons(context: ActionContext, buttons: readonly RowButton[], origin: Origin): Promise<void> {
  const picked = buttons.length === 1 ? buttons[0]?.label : await context.shell.dialogs.pick({ title: 'Which one?', choices: buttons.map((one) => ({ id: one.label, title: one.label })) });
  const button = buttons.find((one) => one.label === picked);
  if (button) await runAction(context, button.action, { ...origin, button: withQuestion(button, origin.asks) });
}
