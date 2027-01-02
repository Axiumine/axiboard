// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board of the voice, for the pages of the app alone: a paired phone has no
// such call. What a page says is checked here, one act at a time.
import type { WebContents } from 'electron';
import { fieldsOf } from '../../common/unknown-values';
import type { AllowedThinker, VoicePlanAct } from '../../common/ipc/voice-plan-api';
import type { Exact, PlanProposals } from '../manage/plan-proposals';
import type { Board } from '../reasoning/board';
import type { PlanActs } from '../reasoning/plan-acts';
import type { ShowWhere } from '../show-where/show-where';
import { isAppPage } from './app-page';
import type { PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

/** Longer than this nobody writes what they want otherwise. */
const MAX_CHARS = 4000;
export const NOT_DONE = 'It was not done.';

/** A call, and which page made it. */
type CallOfPage = PageEvent & { sender: WebContents };

/** The CLIs that may think about the user's tasks. */
export interface Thinkers {
  allowed: () => AllowedThinker[];
  disallow: (provider: string) => void;
}

export interface VoicePlanCalls {
  board: Pick<Board, 'view'>;
  acts: PlanActs;
  plans: Pick<PlanProposals, 'inSight'>;
  where: Pick<ShowWhere, 'inSight'>;
  thinkers: Thinkers;
  isPageInFront: (page: WebContents) => boolean;
}

const exactIn = (value: unknown): Exact => {
  const { id, revision, hash } = fieldsOf(value);
  return { id: String(id), revision: Number(revision), hash: String(hash) };
};

const ALONE = new Set<unknown>(['explain-all', 'stop', 'pause', 'resume', 'try-again', 'cancel-thinking', 'think-again'] satisfies VoicePlanAct['act'][]);
const isAlone = (act: unknown): act is Exclude<VoicePlanAct['act'], 'remove-step' | 'step-done' | 'show-where' | 'explain' | 'think-with' | 'change' | 'open-session'> => ALONE.has(act);

const textIn = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, MAX_CHARS) : '');

/** On one step: which, and in which text. */
function onStepIn(act: 'remove-step' | 'step-done', { plan, stepId }: Record<string, unknown>): VoicePlanAct | null {
  const id = textIn(stepId);
  return id ? { act, plan: exactIn(plan), stepId: id } : null;
}

/** A look, by whom the page says that the user read. */
function whereIn(fields: Record<string, unknown>): VoicePlanAct | null {
  const [id, app] = [textIn(fields.stepId), textIn(fields.app)];
  const goesTo = fields.goesTo === null ? null : textIn(fields.goesTo);
  return id && app && goesTo !== '' ? { act: 'show-where', plan: exactIn(fields.plan), stepId: id, app, goesTo } : null;
}

/** One of the acts with all it takes, or null. */
export function actIn(value: unknown): VoicePlanAct | null {
  const fields = fieldsOf(value);
  const { act, step, provider, sessionId, wanted } = fields;
  if (isAlone(act)) return { act };
  if (act === 'remove-step' || act === 'step-done') return onStepIn(act, fields);
  if (act === 'show-where') return whereIn(fields);
  if (act === 'explain') return Number.isInteger(step) ? { act, step: Number(step) } : null;
  const text = textIn({ 'think-with': provider, 'open-session': sessionId, change: wanted }[String(act)]);
  if (!text) return null;
  if (act === 'think-with') return { act, provider: text };
  return act === 'open-session' ? { act, sessionId: text } : { act: 'change', wanted: text };
}

export function registerVoicePlan(ipcMain: Pick<IpcMainLike, 'handle'>, { board, acts, plans, where, thinkers, isPageInFront }: VoicePlanCalls): void {
  ipcMain.handle('get-voice-board', (event: PageEvent | null) => (isAppPage(event) ? board.view() : null));
  ipcMain.handle('voice-plan-in-sight', (event: CallOfPage | null, exact: unknown, isInSight: unknown) => {
    if (!event || !isAppPage(event)) return;
    const shows = isInSight === true && isPageInFront(event.sender);
    const { where: of } = fieldsOf(exact);
    const { stepId, goesTo } = fieldsOf(of);
    if (of === undefined) plans.inSight(exactIn(exact), event.sender.id, shows);
    else where.inSight({ plan: exactIn(exact), stepId: textIn(stepId), goesTo: textIn(goesTo) }, event.sender.id, shows);
  });
  ipcMain.handle('approve-voice-plan', (event: PageEvent | null, exact: unknown, mode: unknown) => (isAppPage(event) && (mode === 'do-it' || mode === 'guide') ? acts.approve(exactIn(exact), mode) : NOT_DONE));
  ipcMain.handle('act-on-voice-plan', (event: PageEvent | null, value: unknown) => {
    const act = isAppPage(event) ? actIn(value) : null;
    return act ? acts.act(act) : NOT_DONE;
  });
  ipcMain.handle('get-voice-thinkers', (event: PageEvent | null) => (isAppPage(event) ? thinkers.allowed() : []));
  ipcMain.handle('disallow-voice-thinker', (event: PageEvent | null, provider: unknown) => {
    if (isAppPage(event)) thinkers.disallow(String(provider));
  });
}
