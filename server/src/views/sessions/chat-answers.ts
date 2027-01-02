// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers given from the chat to what the CLI's prompt shows, a question or a plan: typed in the session's terminal, as
// the phone app types them, once it is certain that the prompt still shows it. A message goes by ui/session-input.ts.
import { answerKeys, APPROVE_PLAN_KEYS, changePlanKeys, NO_ANSWER, pickOption, typeKeys, writeAnswer } from '@axiboard/shared/chat/answer-keys';
import type { Answer, Question } from '@axiboard/shared/chat/questions';
import type { Link } from '../../link/link';
import { attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { askedPermission, pause, shownPrompt } from '../../ui/session-input';

const OWN = 'own';
const DONE = 'done';

/** One answer, from the list of options; null when the user leaves. */
export async function askAnswer(dialogs: Dialogs, question: Question): Promise<Answer | null> {
  let answer = NO_ANSWER;
  for (;;) {
    const tick = (index: number): string => {
      if (!question.multiSelect) return '';
      return answer.chosen.includes(index) ? '[x] ' : '[ ] ';
    };
    const options = question.options.map((option, index) => ({ id: String(index), title: `${tick(index)}${option.label}`, detail: option.description }));
    const extra = [{ id: OWN, title: 'Write my own…' }, ...(question.multiSelect ? [{ id: DONE, title: 'Done' }] : [])];
    const picked = await dialogs.pick({ title: question.text, choices: [...options, ...extra] });
    if (picked === null) return null;
    if (picked === DONE) return answer;
    if (picked === OWN) {
      const text = await dialogs.prompt({ title: question.text, verb: 'answer', multiline: true });
      if (text === null) return null;
      return writeAnswer(question, answer, text);
    }
    answer = pickOption(question, answer, Number(picked));
    if (!question.multiSelect) return answer;
  }
}

/** The tool call that is answered. */
interface Answered {
  readonly sessionId: string;
  readonly id: string;
}

/**
 * Types an answer, unless what it answers is gone: another device may have answered it while a dialog was open, and the
 * keys would then answer what came after it, a permission too.
 */
async function answerIn(link: Link, dialogs: Dialogs, { sessionId, id }: Answered, keys: string[]): Promise<void> {
  await attempt(dialogs, async () => {
    if ((await shownPrompt(link, sessionId)) !== id || (await askedPermission(link, sessionId))) throw new Error('That no longer waits for an answer: nothing was typed.');
    await typeKeys(keys, (data) => link.request('terminal-input', sessionId, data), pause);
  });
}

export async function answerQuestions(link: Link, dialogs: Dialogs, sessionId: string, { id, questions }: { id: string; questions: Question[] }): Promise<void> {
  const answers: Answer[] = [];
  for (const question of questions) {
    const answer = await askAnswer(dialogs, question);
    if (!answer) return;
    answers.push(answer);
  }
  await answerIn(link, dialogs, { sessionId, id }, answerKeys(questions, answers));
}

export const approvePlan = (link: Link, dialogs: Dialogs, sessionId: string, id: string): Promise<void> => answerIn(link, dialogs, { sessionId, id }, APPROVE_PLAN_KEYS);

export async function changePlan(link: Link, dialogs: Dialogs, sessionId: string, id: string): Promise<void> {
  const text = (await dialogs.prompt({ title: 'Ask for changes to the plan', verb: 'send', multiline: true }))?.trim();
  if (text) await answerIn(link, dialogs, { sessionId, id }, changePlanKeys(text));
}
