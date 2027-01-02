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

const THINKS = { plan: 'Think it through', change: 'Change the plan', explanation: 'Explain' } as const;
const UNDO = 'Undo the last thing';
const WHERE = 'Show me where';
const removal = (step: number): string => `Remove step ${step}`;

const WORDS: WordsOf = {
  answered: ({ yes }) => done(yes ? 'Yes' : 'No', yes ? 'The question has your yes.' : 'Nothing was done.'),
  approved: ({ mode }) => done('Approve the plan', mode === 'guide' ? 'You do the steps, and the app shows them.' : 'The plan has your yes.'),
  'click-only': () => asks('Yes', 'Only a click answers this one.'),
  'by-hand': ({ how }) => asks('Not done yet', `A sound of the computer can say this too, so it does not count. ${how}.`),
  // On a server what is typed in its terminal counts as a device's, and a list takes a press there too.
  'by-press': ({ isOnServer }) => asks('Not done yet', isOnServer ? 'The yes is a press: answer with the buttons of the question or of the plan, or press the line of the list.' : 'From a device the yes is a press: answer with the buttons of the question or of the plan.'),
  'no-screen': () => failed(WHERE, 'A server has no screen, so Axiboard cannot show you where.'),
  'too-soon': () => asks('An answer', 'It came before the question could be read. Say it again.'),
  'look-first': () => asks('An answer', 'Look at it first: it is in front of you now. Then say it again.'),
  expired: () => asks('Approve the plan', 'It waited for half an hour, and can no longer be approved. Have it thought through again.'),
  rewriting: () => asks('Approve the plan', 'It is being thought through again: wait for the new text, or say stop.'),
  'which-plan': () => asks('Change a plan', ''),
  'which-one': () => asks('An answer', 'A question and a plan both wait: click the one you mean.'),
  'who-does-it': ({ how }) => asks('Approve the plan', `It uses the screen. ${how}.`),
  withdrawn: () => done('No', 'It was taken away, and nothing was done.'),
  stopped: () => done('Stop', 'The plan was stopped.'),
  paused: () => done('Pause', 'The plan waits.'),
  resumed: () => done('Go on', 'The plan goes on.'),
  'step-removed': ({ step }) => done(removal(step), 'It is no longer in the plan.'),
  'no-step': ({ step }) => failed(removal(step), 'The plan has no such step.'),
  'already-done': ({ step }) => failed(removal(step), 'That step was already done.'),
  'only-step': ({ step }) => failed(removal(step), 'It is the only step of the plan.'),
  picked: ({ place }) => done(`Number ${place}`, ''),
  explain: () => asks('Explain', 'What it is about is in the question, on the screen.'),
  'no-step-to-explain': ({ step }) => failed(`Explain step ${step}`, 'The plan has no such step.'),
  thinking: ({ at }) => done(THINKS[at], ''),
  'no-task': () => asks('Think it through', 'About what? Say it in the same sentence: “help me think about how to add the tests”.'),
  'at-work': () => failed('Think it through', 'A plan is being carried out. Pause it to change it, or stop it to think of something else.'),
  'nobody-thinks': () => failed('Think it through', 'There is no task to think of again, or who you named is turned off in Settings.'),
  'left-thinking': () => done('Stop', 'It is no longer being thought through.'),
  'step-done': () => done('Step done', ''),
  'step-just-changed': () => asks('A step of the plan', 'The plan had just changed: look at it, and say it again.'),
  'step-failed': () => asks('Step done', 'That step did not go well. If its work is done all the same, press Done; if not, press Try again.'),
  'began-again': () => done('Try again', ''),
  looking: () => done(WHERE, 'It looks for the place of this step. The board says what comes of it.'),
  'not-shown': ({ why }) => failed(WHERE, why),
  'nothing-to-undo': () => failed(UNDO, 'The voice did nothing that is left to undo.'),
  undone: ({ what }) => done(UNDO, `Undone: ${what.value}`),
  'cannot-undo': ({ what }) => failed(UNDO, `The last thing cannot be undone: ${what.value}`),
  'not-undone': ({ what, why }) => failed(UNDO, `Not undone: ${what.value}. ${why.value}`),
};

export const wordsOf = <Name extends Did>(did: Name, heard: Heard & { did: Name }): Told => WORDS[did](heard);
