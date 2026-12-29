// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is answered and written from the chat: typed in the session's terminal, as the phone app types it.
import { answerKeys, APPROVE_PLAN_KEYS, changePlanKeys, NO_ANSWER, pickOption, typeKeys, writeAnswer } from '@axiboard/shared/chat/answer-keys';
import type { Answer, Question } from '@axiboard/shared/chat/questions';
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';

const OWN = 'own';
const DONE = 'done';
const ESC = '\u001b';

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** One answer, from the list of options; null when the user leaves. */
export async function askAnswer(dialogs: Dialogs, question: Question): Promise<Answer | null> {
  let answer: Answer = NO_ANSWER;
  for (;;) {
    const options = question.options.map((option, index) => ({ id: String(index), title: `${question.multiSelect ? (answer.chosen.includes(index) ? '[x] ' : '[ ] ') : ''}${option.label}`, detail: option.description }));
    const extra = [{ id: OWN, title: 'Write my own…' }, ...(question.multiSelect ? [{ id: DONE, title: 'Done' }] : [])];
    const picked = await dialogs.pick({ title: question.text, choices: [...options, ...extra] });
    if (picked === null) return null;
    if (picked === DONE) return answer;
    if (picked === OWN) {
      const text = await dialogs.prompt({ title: question.text, multiline: true });
      if (text === null) return null;
      return writeAnswer(question, answer, text);
    }
    answer = pickOption(question, answer, Number(picked));
    if (!question.multiSelect) return answer;
  }
}

/** Types keys in the session's terminal; what the computer refuses is said. */
export async function typeIn(link: Link, dialogs: Dialogs, sessionId: string, keys: string[]): Promise<void> {
  await attempt(dialogs, () => typeKeys(keys, (data) => link.request('terminal-input', sessionId, data), pause));
}

export async function answerQuestions(link: Link, dialogs: Dialogs, sessionId: string, questions: Question[]): Promise<void> {
  const answers: Answer[] = [];
  for (const question of questions) {
    const answer = await askAnswer(dialogs, question);
    if (!answer) return;
    answers.push(answer);
  }
  await typeIn(link, dialogs, sessionId, answerKeys(questions, answers));
}

export const approvePlan = (link: Link, dialogs: Dialogs, sessionId: string): Promise<void> => typeIn(link, dialogs, sessionId, APPROVE_PLAN_KEYS);

export async function changePlan(link: Link, dialogs: Dialogs, sessionId: string): Promise<void> {
  const text = (await dialogs.prompt({ title: 'Ask for changes to the plan', multiline: true }))?.trim();
  if (text) await typeIn(link, dialogs, sessionId, changePlanKeys(text));
}

/** A message, pasted in the CLI's prompt and sent. Control characters would end the paste, so they go. */
export const messageKeys = (text: string): string[] => [`${ESC}[200~${text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')}${ESC}[201~`, '\r'];

export async function writeMessage(link: Link, dialogs: Dialogs, sessionId: string): Promise<void> {
  const text = (await dialogs.prompt({ title: 'Message', multiline: true }))?.trim();
  if (text) await typeIn(link, dialogs, sessionId, messageKeys(text));
}
