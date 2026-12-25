// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user is asked as Axiboard is about to use the screen for a step of
// the plan they approved. The plan's own yes is enough only where the pictures
// stay on this computer, the step is not marked, and the system asks nothing.
// Otherwise they are asked each time a control begins, on the computer alone.

import { providerLabel, type WorkChoice } from '../../../shared/src/settings-work';
import { quoted, visible } from '../manage/confirm-text';
import { ANSWER_MS, type Confirmations } from '../manage/confirmations';
import type { ApprovedStep } from '../manage/plan-proposals';
import type { StepRisk } from '../manage/step-risk';
import { CANCELLED, refuse } from '../session-control-messages';
import { VOICE_ID, VOICE_NAME } from '../voice/voice-id';
import { isForAll } from './caution';

export interface ToAllow {
  step: ApprovedStep;
  who: WorkChoice;
  /** The program, by the name the system gives it. */
  app: string;
  /** What the system's own question will show, when it has one to ask. */
  code: string | null;
  /** The plan takes a click: a text that others wrote came into the conversation. */
  isClickOnly: boolean;
  minutes: number;
  /** This system never says what is under the mouse, so each click is asked about. */
  asksEach: boolean;
}

const isLocal = ({ provider }: WorkChoice): boolean => provider === 'local';

export const needsYes = ({ step, who, code }: ToAllow): boolean => !isLocal(who) || step.step.marks.length > 0 || code !== null;

const MAY: Readonly<Record<StepRisk, string>> = {
  deletes: 'delete something', moves: 'move something', overwrites: 'overwrite something', publishes: 'send or publish something', unsure: 'do something nobody could tell in advance',
};

const ASKS_EACH = 'On this system Axiboard asks before each click, drag, Enter and Space, and before it types in another field: the system does not say what is there. The frame shows you the place, and nothing is done until you click “Do it”.';
const NO = 'You said no, so nothing was done.';
const ENDED = 'There was no answer, so nothing was done.';
const BUSY = 'Another question of the voice waits for you: answer that one, then press Try again.';

/** What may not come back is a click's, though the plan has its yes. */
const answersOf = ({ step: { step }, isClickOnly }: ToAllow): 'click' | 'voice-or-click' => (step.marks.length || isClickOnly ? 'click' : 'voice-or-click');

const looksAt = (who: WorkChoice): string => (isLocal(who)
  ? 'The local model. The pictures of the window stay on this computer, in memory.'
  : `${providerLabel(who.provider)}. What the step says and a picture of the window go to its model before each act, with your own login: all that the window shows.`);

/** What the user reads before they answer. `stops`: how they stop it. */
function detailsOf({ step: { step, place }, who, code, asksEach, stops }: ToAllow & { stops: string }): { label: string; value: string }[] {
  const others = step.apps.length > 1 ? ` The step names ${step.apps.map(quoted).join(', ')}, and no other app is touched.` : ' No other app is touched.';
  const isMarked = step.marks.length > 0;
  return [
    ...(code === null ? [] : [{ label: 'Then your Mac asks', value: `For Touch ID or your password, with the code ${code}. If it shows another code, or none, cancel it: it is not Axiboard that asks.` }]),
    { label: `Step ${place}`, value: visible(step.text) },
    ...(isMarked ? [{ label: 'It may', value: `${step.marks.map(mark => MAY[mark]).join(', ')}.` }] : []),
    { label: 'It does', value: `Clicks, scrolls, types and presses keys in this app, on its own.${others}` },
    ...(asksEach && !isForAll(step.marks) ? [{ label: 'It asks', value: ASKS_EACH }] : []),
    { label: 'Who looks', value: looksAt(who) },
    { label: 'To stop it', value: stops },
  ];
}

/** Ends the call unless the user says yes. */
export async function allowControl(confirmations: Pick<Confirmations, 'request'>, asked: ToAllow & { stops: string }, signal: AbortSignal): Promise<void> {
  const question = confirmations.request({
    sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME, tool: 'use_screen', title: `Use ${quoted(asked.app)} for ${asked.minutes} minutes?`,
    answers: answersOf(asked), details: detailsOf(asked),
  }, { timeoutMs: ANSWER_MS, signal });
  if (!question) return refuse(BUSY);
  const answer = await question.answer;
  if (answer === 'no') refuse(NO);
  if (answer !== 'yes') refuse(signal.aborted ? CANCELLED : ENDED);
}
