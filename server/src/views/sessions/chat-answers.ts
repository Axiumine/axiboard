// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is answered and written from the chat: typed in the session's terminal, as the phone app types it.
import { groupTools } from '@axiboard/shared/chat/chat-groups';
import { answerKeys, APPROVE_PLAN_KEYS, changePlanKeys, NO_ANSWER, pickOption, typeKeys, writeAnswer } from '@axiboard/shared/chat/answer-keys';
import type { Answer, Question } from '@axiboard/shared/chat/questions';
import { Transcript } from '@axiboard/shared/chat/transcript';
import { isList } from '@axiboard/shared/is-record';
import { liveFromStates } from '@axiboard/shared/session-rows';
import type { Dialogs } from '../../ui/contract';
import { chatDraft } from '../../ui/drafts';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';
import { openPrompt } from './chat-model';
import { FIRST_ENTRIES } from './use-transcript';

const OWN = 'own';
const DONE = 'done';
const ESC = '\u001b';

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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
      const text = await dialogs.prompt({ title: question.text, multiline: true });
      if (text === null) return null;
      return writeAnswer(question, answer, text);
    }
    answer = pickOption(question, answer, Number(picked));
    if (!question.multiSelect) return answer;
  }
}

/** Types keys in the session's terminal; what the computer refuses is said. True when they were typed. */
export async function typeIn(link: Link, dialogs: Dialogs, sessionId: string, keys: string[]): Promise<boolean> {
  return attempt(dialogs, () => typeKeys(keys, (data) => link.request('terminal-input', sessionId, data), pause));
}

/** Whether the CLI's prompt still shows this tool call: another device may have answered it while a dialog was open. */
async function stillOpen(link: Link, sessionId: string, id: string): Promise<boolean> {
  const result = link.has('read-session-tail') ? await link.request('read-session-tail', sessionId, FIRST_ENTRIES) : await link.request('read-session-entries', sessionId, 0);
  const entries: unknown[] = result.entries ?? [];
  return openPrompt(groupTools(new Transcript({ thinking: true }).add(entries)))?.id === id;
}

/** Types an answer given in a dialog, unless what it answers is gone. */
async function answerIn(link: Link, dialogs: Dialogs, { sessionId, id }: { sessionId: string; id: string }, keys: string[]): Promise<void> {
  await attempt(dialogs, async () => {
    if (!(await stillOpen(link, sessionId, id))) throw new Error('That no longer waits for an answer: nothing was typed.');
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

export const approvePlan = (link: Link, dialogs: Dialogs, sessionId: string): Promise<boolean> => typeIn(link, dialogs, sessionId, APPROVE_PLAN_KEYS);

export async function changePlan(link: Link, dialogs: Dialogs, sessionId: string, id: string): Promise<void> {
  const text = (await dialogs.prompt({ title: 'Ask for changes to the plan', multiline: true }))?.trim();
  if (text) await answerIn(link, dialogs, { sessionId, id }, changePlanKeys(text));
}

/** A message, pasted in the CLI's prompt and sent. Control characters but tabs and new lines would end the paste. */
export function messageKeys(text: string): string[] {
  const written = text.replace(/\p{Cc}/gu, (control) => (control === '\t' || control === '\n' ? control : ''));
  return [`${ESC}[200~${written}${ESC}[201~`, '\r'];
}

/** The desktop's words for a message a prompt of the terminal holds back. */
export const heldText = (cli: string): string => `Not sent: ${cli} is asking something in the terminal. Answer it there first.`;

/**
 * Whether the session asks something in its terminal now, read at this moment: what is typed into a prompt answers it,
 * and Enter on a permission's is a yes. Axiboard's own questions mark a session as waiting too, but are not typed into.
 */
async function isAsking(link: Link, sessionId: string): Promise<boolean> {
  const states = await link.request('get-session-states');
  const state = liveFromStates(isList(states) ? states : [], {})[sessionId];
  if (!state?.attention || state.exited) return false;
  const confirmations = link.has('get-confirmations') ? await link.request('get-confirmations') : [];
  return !confirmations.some((one) => one.sessionId === sessionId);
}

export interface Written {
  /** The id the session has when the message is sent: it may have got another one while it was written. */
  readonly current: string;
  /** The name of its CLI. */
  readonly cli?: string | undefined;
}

/** Types the message, unless the session asks something by now; true when it was typed. */
async function sendMessage(link: Link, dialogs: Dialogs, { current: sessionId, cli = 'Claude' }: Written, text: string): Promise<boolean> {
  return attempt(dialogs, async () => {
    if (await isAsking(link, sessionId)) throw new Error(heldText(cli));
    await typeKeys(messageKeys(text), (data) => link.request('terminal-input', sessionId, data), pause);
  });
}

/** Asks a message and sends it. It is the session's draft until it is typed: `sent` then drops it. */
export async function writeMessage(link: Link, dialogs: Dialogs, session: Written, sent: () => void): Promise<void> {
  const text = (await dialogs.prompt({ title: 'Message', multiline: true, draft: chatDraft(session.current) }))?.trim();
  if (text && (await sendMessage(link, dialogs, session, text))) sent();
}
