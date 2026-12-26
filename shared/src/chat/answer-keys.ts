// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that answer Claude Code's own prompts from the Chat: the questions of
// AskUserQuestion and a plan put up for approval. The prompt stays the CLI's:
// what is chosen in a card is typed into its terminal, a key at a time.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import type { Answer, Question } from './questions';

const UP = '\u001b[A';
const RIGHT = '\u001b[C';
const LEFT = '\u001b[D';
const ENTER = '\r';

/** Between two keys: the prompt draws its next step before it can read the next one. */
const KEY_GAP_MS = 120;

const NO_ANSWER: Answer = { chosen: [], written: '' };

/** What was written, with no character the terminal would take for a key or for the end of the paste. */
function plain(text: string): string {
  const kept = Array.from(text.replaceAll('\t', ' ')).filter((char) => char === '\n' || (char >= ' ' && !(char >= '\u007f' && char <= '\u009f')));
  return kept.join('').trim();
}

const paste = (text: string): string => `\u001b[200~${plain(text)}\u001b[201~`;

const isAnswered = (answer: Answer): boolean => answer.chosen.length > 0 || plain(answer.written) !== '';

/** The answer once option `index` is picked: the only one, or one more (one less, when it was picked) where several can be. */
function pickOption(question: Question, answer: Answer, index: number): Answer {
  if (!question.multiSelect) return { chosen: [index], written: '' };
  const others = answer.chosen.filter((chosen) => chosen !== index);
  return { ...answer, chosen: others.length < answer.chosen.length ? others : [...others, index].sort((a, b) => a - b) };
}

/** The answer once `text` is written: in place of the option picked, or beside them where several can be. */
function writeAnswer(question: Question, answer: Answer, text: string): Answer {
  return { chosen: question.multiSelect || !plain(text) ? answer.chosen : [], written: text };
}

/**
 * One question. A number picks its option, and with one choice also goes on;
 * the number after the last is "Type something else". Where several can be
 * picked the numbers only tick: Up from the first row reaches the text, and
 * Right (or Enter, from the text) the row that goes on.
 */
function keysOf(question: Question, answer: Answer, alone: boolean): string[] {
  const numbers = answer.chosen.map((index) => String(index + 1));
  const written = plain(answer.written);
  if (!question.multiSelect) return written ? [String(question.options.length + 1), paste(written), ENTER] : numbers;
  if (written) return [...numbers, UP, paste(written), ENTER, ENTER];
  return alone ? [...numbers, RIGHT, ENTER] : [...numbers, RIGHT];
}

/** The keys that give `answers`, one per question. Several questions start from the first tab and end with "Submit answers". */
function answerKeys(questions: Question[], answers: Answer[]): string[] {
  const alone = questions.length === 1;
  const keys = questions.flatMap((question, index) => keysOf(question, answers[index] ?? NO_ANSWER, alone));
  return alone ? keys : [...questions.map(() => LEFT), ...keys, '1'];
}

/** Approves a plan: the first choice of its prompt. */
const APPROVE_PLAN_KEYS = ['1'];

/** Asks for a change of the plan: the last choice of its prompt ("Tell Claude what to change"), one up from the first. */
const changePlanKeys = (text: string): string[] => [UP, paste(text), ENTER];

/** Types the keys one after the other; `pause` waits that many milliseconds. */
async function typeKeys(keys: string[], write: (data: string) => unknown, pause: (ms: number) => Promise<void>): Promise<void> {
  for (const [index, key] of keys.entries()) {
    if (index) await pause(KEY_GAP_MS);
    await write(key);
  }
}

export {
  APPROVE_PLAN_KEYS,
  NO_ANSWER,
  answerKeys,
  changePlanKeys,
  isAnswered,
  pickOption,
  typeKeys,
  writeAnswer,
};
