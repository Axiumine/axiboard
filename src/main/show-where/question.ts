// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user is asked before one look at a window where the system has a
// question of its own: on a Mac, to unlock the program that sees. Theirs shows
// a code, which they have to have read here first: so only the computer asks.

import type { Confirmations } from '../manage/confirmations';
import { ANSWER_MS } from '../manage/confirmations';
import { quoted, visible } from '../manage/confirm-text';
import type { Guided } from '../reasoning/plan-work';
import { macAsks } from '../screen/unlock';
import { CANCELLED, refuse } from '../session-control-messages';
import { VOICE_ID, VOICE_NAME } from '../voice/voice-id';

export interface ToUnlock {
  step: Guided;
  /** The program, by the name the system gives it. */
  app: string;
  /** Who gets the picture; null when it stays on this computer. */
  goesTo: string | null;
  code: string;
}

const looksAt = (goesTo: string | null): string => (goesTo === null ? 'The local model. The picture of the window stays on this computer, in memory.' : `${goesTo}. What the step says and a picture of the window go to its model, with your own login: all that the window shows.`);

/** Ends the call unless the user says yes. */
export async function allowLook(confirmations: Pick<Confirmations, 'request'>, { step: { step, place, level }, app, goesTo, code }: ToUnlock, signal: AbortSignal): Promise<void> {
  const question = confirmations.request(
    {
      sessionId: VOICE_ID,
      from: VOICE_NAME,
      client: VOICE_NAME,
      tool: 'show_where',
      title: `Look at ${quoted(app)} once?`,
      answers: level,
      where: 'computer',
      details: [
        { label: 'Then your Mac asks', value: macAsks(code) },
        { label: `Step ${place}`, value: visible(step.text) },
        { label: 'It does', value: 'Marks on the window where to go for this step. It presses and types nothing.' },
        { label: 'Who looks', value: looksAt(goesTo) },
      ],
    },
    { timeoutMs: ANSWER_MS, signal },
  );
  if (!question) return refuse('Another question of the voice waits for you: answer that one, then ask again.');
  const answer = await question.answer;
  if (answer === 'no') refuse('You said no, so nothing was looked at.');
  if (answer !== 'yes') refuse(signal.aborted ? CANCELLED : 'There was no answer, so nothing was looked at.');
}
