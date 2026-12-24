// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the panel says of a decision (spoken-control.ts), for the user.

import type { Change } from './turns';
import type { Heard } from './spoken-control';

type Did = Heard['did'];
type Told = Pick<Change, 'action' | 'outcome' | 'state'>;
type WordsOf = { [Name in Did]: (heard: Heard & { did: Name }) => Told };

const done = (action: string, outcome: string): Told => ({ action, outcome, state: 'done' });
const asks = (action: string, outcome: string): Told => ({ action, outcome, state: 'asks' });
const failed = (action: string, outcome: string): Told => ({ action, outcome, state: 'failed' });

const UNDO = 'Undo the last thing';
const removal = (step: number): string => `Remove step ${step}`;

const WORDS: WordsOf = {
  answered: ({ yes }) => done(yes ? 'Yes' : 'No', yes ? 'The question has your yes.' : 'Nothing was done.'),
  approved: ({ mode }) => done('Approve the plan', mode === 'guide' ? 'You do the steps, and the app shows them.' : 'The plan has your yes.'),
  'click-only': () => asks('Yes', 'Only a click answers this one.'),
  'too-soon': () => asks('An answer', 'It came before the question could be read. Say it again.'),
  'look-first': () => asks('An answer', 'Look at it first: it is in front of you now. Then say it again.'),
  'which-one': () => asks('An answer', 'A question and a plan both wait: click the one you mean.'),
  'who-does-it': () => asks('Approve the plan', 'It uses the screen. Say "do it", or "guide me".'),
  withdrawn: () => done('No', 'It was taken away, and nothing was done.'),
  stopped: () => done('Stop', 'The plan was stopped.'),
  paused: () => done('Pause', 'The plan waits.'),
  resumed: () => done('Go on', 'The plan goes on.'),
  'step-removed': ({ step }) => done(removal(step), 'It is no longer in the plan.'),
  'no-step': ({ step }) => failed(removal(step), 'The plan has no such step.'),
  'already-done': ({ step }) => failed(removal(step), 'That step was already done.'),
  'only-step': ({ step }) => failed(removal(step), 'It is the only step of the plan.'),
  picked: ({ place }) => done(`Number ${place}`, ''),
  explain: ({ about }) => asks('Explain', about === 'plan' ? 'What each step does is in the plan, on the screen.' : 'What it is about is in the question, on the screen.'),
  'nothing-to-undo': () => failed(UNDO, 'The voice did nothing that is left to undo.'),
  undone: ({ what }) => done(UNDO, `Undone: ${what.value}`),
  'cannot-undo': ({ what }) => failed(UNDO, `The last thing cannot be undone: ${what.value}`),
  'not-undone': ({ what, why }) => failed(UNDO, `Not undone: ${what.value}. ${why.value}`),
};

export const wordsOf = <Name extends Did>(did: Name, heard: Heard & { did: Name }): Told => WORDS[did](heard);
