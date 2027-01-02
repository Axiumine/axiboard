// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user is asked as Axiboard is about to use the screen for a step of
// the plan they approved. The plan's own yes is enough only where the pictures
// stay on this computer, the step is not marked, and the system asks nothing.
// Otherwise they are asked, each time a control begins, on the computer or on a
// phone that signs its yes (screen/signed-yes.ts), and on no other device.

import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { providerLabel, type WorkChoice } from '../../../shared/src/settings-work';
import { quoted, visible } from '../manage/confirm-text';
import { ANSWER_MS, type Confirmations } from '../manage/confirmations';
import type { ApprovedStep } from '../manage/plan-proposals';
import type { StepRisk } from '../manage/step-risk';
import { macAsks } from '../screen/unlock';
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

/** What the app adds to it: how the user ends it, and whether a phone may sign a yes here. */
interface Around {
  stops: Stops;
  canSign: boolean;
}

const isLocal = ({ provider }: WorkChoice): boolean => provider === 'local';

export const needsYes = ({ step, who, code }: ToAllow): boolean => !isLocal(who) || step.step.marks.length > 0 || code !== null;

const MAY: Readonly<Record<StepRisk, string>> = {
  deletes: 'delete something',
  moves: 'move something',
  overwrites: 'overwrite something',
  publishes: 'send or publish something',
  unsure: 'do something Axiboard could not work out in advance',
};

const ASKS_EACH = 'Before each click, drag, Enter or Space, and before it types in a new field, Axiboard shows you the place and waits. Nothing is done until you click “Do it”.';
const NO = 'You said no, so nothing was done.';
const ENDED = 'There was no answer, so nothing was done.';
const BUSY = 'Axiboard is already asking you something else. Answer that, then press Try again.';

/** What may not come back is a click's, though the plan has its yes. */
const answersOf = ({ step: { step }, isClickOnly }: ToAllow): 'click' | 'voice-or-click' => (step.marks.length || isClickOnly ? 'click' : 'voice-or-click');

const looksAt = (who: WorkChoice): string =>
  isLocal(who) ? 'The local model. The pictures of the window stay on this computer, in memory.' : `${providerLabel(who.provider)}, with your own login. Before each action it gets the text of the step and a picture of the window, with all that the window shows. Hide what it should not see before you say yes.`;

/** How the user stops it: for a while, or with all of the plan. */
export interface Stops {
  pause: string;
  end: string;
}

/** What the user reads before they answer. */
function detailsOf({ step: { step, place }, who, code, asksEach, stops }: ToAllow & Around): ConfirmationDetail[] {
  const others = step.apps.length > 1 ? ` The step names ${step.apps.map(quoted).join(', ')}, and it touches no other app.` : ' It touches no other app.';
  const isMarked = step.marks.length > 0;
  return [
    ...(code === null ? [] : [{ label: 'Then your Mac asks', value: macAsks(code), here: true as const }]),
    { label: `Step ${place}`, value: visible(step.text) },
    ...(isMarked ? [{ label: 'It may', value: `${step.marks.map((mark) => MAY[mark]).join(', ')}.` }] : []),
    { label: 'It does', value: `Axiboard clicks, scrolls, types and presses keys in this app by itself.${others}` },
    ...(asksEach && !isForAll(step.marks) ? [{ label: 'It asks', value: ASKS_EACH }] : []),
    { label: 'Who looks', value: looksAt(who) },
    { label: 'To pause it', value: stops.pause },
    { label: 'To end it', value: stops.end },
  ];
}

/** Ends the call unless the user says yes. */
export async function allowControl(confirmations: Pick<Confirmations, 'request'>, asked: ToAllow & Around, signal: AbortSignal): Promise<void> {
  const question = confirmations.request(
    {
      sessionId: VOICE_ID,
      from: VOICE_NAME,
      client: VOICE_NAME,
      tool: 'use_screen',
      title: `Let Axiboard use ${quoted(asked.app)} for ${asked.minutes} minutes?`,
      answers: answersOf(asked),
      details: detailsOf(asked),
      where: 'computer',
      ...(asked.canSign ? { wish: { app: asked.app, hands: true, minutes: asked.minutes } } : {}),
    },
    { timeoutMs: ANSWER_MS, signal },
  );
  if (!question) return refuse(BUSY);
  const answer = await question.answer;
  if (answer === 'no') refuse(NO);
  if (answer !== 'yes') refuse(signal.aborted ? CANCELLED : ENDED);
}
