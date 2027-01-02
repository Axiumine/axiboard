// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the board, what the desktop's buttons do (renderer/views/voice/board). What starts or goes on with work is
// a letter and then Enter: the letter says what Enter will do. What ends or holds, or only reads, is a letter. None of
// j, k, g, G, "/", Escape or the arrows is one of these: they move over the steps and scroll.
import type { VoiceBoard, VoicePlan, VoicePlanAct, VoicePlanStep } from '../../../../src/common/ipc/voice-plan-api';
import type { Dialogs, KeyBinding } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

export interface BoardAsks {
  readonly board: VoiceBoard;
  readonly act: (act: VoicePlanAct) => void;
  /** Says what Enter will do, and does it on Enter (ui/prepared.tsx). */
  readonly prepare: (asks: string, give: () => void) => void;
  readonly dialogs: Dialogs;
}

const OPEN: ReadonlySet<VoicePlan['state']> = new Set(['proposed', 'approved', 'paused']);

const exactOf = ({ id, revision, hash }: VoicePlan): Pick<VoicePlan, 'id' | 'revision' | 'hash'> => ({ id, revision, hash });

/** Another text of the plan is being written: this one takes no yes and no change. */
export const isRewriting = ({ thinking }: VoiceBoard): boolean => thinking !== null && thinking.at !== 'explanation';

const key = (name: string, label: string, run: () => void): KeyBinding => ({ key: name, label, run });

const onStep = ({ act }: BoardAsks, what: 'remove-step' | 'step-done', { plan, step }: { plan: VoicePlan; step: VoicePlanStep }) => {
  return (): void => act({ act: what, plan: exactOf(plan), stepId: step.id });
};

/** "Done" for a step that is the user's or that failed, and "Try again" for one of the app's that did. */
function finishKeys(asks: BoardAsks, plan: VoicePlan, place: number): KeyBinding[] {
  const { act, prepare } = asks;
  const step = plan.steps[place];
  if (!step || (!step.isYours && step.state !== 'failed')) return [];
  const done = key('d', 'step done', () => prepare(`Step ${place + 1} is done.`, onStep(asks, 'step-done', { plan, step })));
  return step.isYours ? [done] : [done, key('a', 'try again', () => prepare(`Try step ${place + 1} again.`, () => act({ act: 'try-again' })))];
}

/** On the step under the cursor, while there is something to do with it. */
export function stepKeys(asks: BoardAsks, plan: VoicePlan, place: number): KeyBinding[] {
  const step = plan.steps[place];
  if (!step || !OPEN.has(plan.state) || step.state === 'done') return [];
  const canRemove = plan.state !== 'approved' && plan.steps.length > 1 && step.state !== 'running';
  return [key('e', 'explain step', () => asks.act({ act: 'explain', step: place + 1 })), ...(canRemove ? [key('x', 'take out', onStep(asks, 'remove-step', { plan, step }))] : []), ...finishKeys(asks, plan, place)];
}

async function change({ act, dialogs }: BoardAsks): Promise<void> {
  const wanted = await dialogs.prompt({ title: 'Change the plan', label: 'What should be different?', verb: 'send' });
  if (wanted?.trim()) act({ act: 'change', wanted });
}

/** On the whole of an open plan. */
export function wholeKeys(asks: BoardAsks, plan: VoicePlan): KeyBinding[] {
  const { act, prepare, board } = asks;
  if (!OPEN.has(plan.state)) return [];
  const { state } = plan;
  const canChange = state !== 'approved' && !isRewriting(board);
  return [
    key('s', 'stop the plan', () => act({ act: 'stop' })),
    ...(state === 'proposed' ? [key('n', 'no', () => act({ act: 'stop' }))] : []),
    ...(state === 'approved' ? [key('p', 'pause', () => act({ act: 'pause' }))] : []),
    ...(state === 'paused' ? [key('r', 'go on', () => prepare('Go on with the plan.', () => act({ act: 'resume' })))] : []),
    key('shift+e', 'explain all', () => act({ act: 'explain-all' })),
    ...(canChange ? [key('c', 'change', () => void change(asks))] : []),
  ];
}

async function thinkWith({ board, act, dialogs }: BoardAsks): Promise<void> {
  const choices = board.others.map(({ provider, label }) => ({ id: provider, title: plainText(label) }));
  const provider = await dialogs.pick({ title: 'Think with another: the task leaves this computer', choices });
  if (provider !== null) act({ act: 'think-with', provider });
}

/** Think it through again: after a problem, or when nobody answered in time, by who wrote it. */
function again({ board: { problem, plan, request, by, thinking }, act }: BoardAsks): (() => void) | null {
  if (thinking) return null;
  if (problem) return () => act({ act: 'think-again' });
  if (plan?.state !== 'expired' || request === '' || !by) return null;
  return () => act({ act: 'think-with', provider: by.provider });
}

/** On the task, with a plan or with none. */
export function taskKeys(asks: BoardAsks): KeyBinding[] {
  const { board, prepare } = asks;
  const { plan, problem, others, thinking } = board;
  const redo = again(asks);
  const canAskAnother = others.length > 0 && !thinking && (plan?.state === 'proposed' || (problem !== null && !plan));
  return [...(redo ? [key('f', 'think again', () => prepare('Think it through again.', redo))] : []), ...(canAskAnother ? [key('t', 'think with another', () => void thinkWith(asks))] : [])];
}
