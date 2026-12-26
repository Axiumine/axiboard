// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions an agent asked (Claude Code's AskUserQuestion; OpenCode's
// question, which the desktop maps onto it) and what was answered, read from
// the call's input and from the text of its result, to show them as a card.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import { fieldsOf, inputObject, isList } from './tool-details';
import type { ChatItem } from './transcript';

export type QuestionOption = { label: string; description: string };
export type Question = { header: string; text: string; multiSelect: boolean; options: QuestionOption[] };

/** What was answered to one question: the options chosen (their places) and what was written by hand. */
export type Answer = { chosen: number[]; written: string };
/** How a question call ended. `answers` has one per question when it was answered, none when cancelled. */
export type Reply = { state: 'answered' | 'unanswered' | 'cancelled'; answers: Answer[] };

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function optionOf(value: unknown): QuestionOption | null {
  const { label, description } = fieldsOf(value);
  return typeof label === 'string' && label ? { label, description: textOf(description) } : null;
}

/** One question, or null when it is not spelled as one. `text` is kept as written: the result repeats it. */
function questionOf(value: unknown): Question | null {
  const { question, header, options, multiSelect } = fieldsOf(value);
  if (typeof question !== 'string' || !question.trim() || !isList(options)) return null;
  const read = options.flatMap((option) => optionOf(option) ?? []);
  if (read.length !== options.length) return null;
  return { header: textOf(header), text: question, multiSelect: multiSelect === true, options: read };
}

/** The questions of a call that asks the user, or null for any other item and for input that cannot be read. */
function questionsOf(item: ChatItem): Question[] | null {
  if (item.kind !== 'tool' || item.name !== 'AskUserQuestion') return null;
  const list = inputObject(item.input)?.questions;
  if (!isList(list) || !list.length) return null;
  const questions = list.flatMap((value) => questionOf(value) ?? []);
  return questions.length === list.length ? questions : null;
}

// The result lists "question"="answer" pairs; Claude Code may add the preview or
// the notes of an answer after its closing quote.
const ANSWER_END = /"(?=$|, "|\. You can now continue|\. Read the answers| selected preview:| user notes:)/;

/** The text answered to a question, empty when the result has none for it. */
function rawAnswer(result: string, question: string): string {
  const marker = `"${question}"="`;
  const start = result.indexOf(marker);
  if (start < 0) return '';
  const rest = result.slice(start + marker.length);
  const end = rest.search(ANSWER_END);
  const answer = end < 0 ? '' : rest.slice(0, end);
  // How OpenCode and Claude Code say that a question got none.
  return answer === 'Unanswered' || answer === '[No preference]' ? '' : answer;
}

/** The options an answer names, and what else it says. Several chosen ones come joined by ", ". */
function answerOf(question: Question, raw: string): Answer {
  const labels = question.options.map((option) => option.label);
  const exact = labels.indexOf(raw);
  if (exact >= 0) return { chosen: [exact], written: '' };
  if (!raw || !question.multiSelect) return { chosen: [], written: raw };
  let rest = `, ${raw}, `;
  const chosen: number[] = [];
  // The longest first, so that a label with a comma is not taken for shorter ones.
  for (const label of [...labels].sort((a, b) => b.length - a.length)) {
    if (!rest.includes(`, ${label}, `)) continue;
    chosen.push(labels.indexOf(label));
    rest = rest.replace(`, ${label}, `, ', ');
  }
  return { chosen, written: rest.slice(2, -2) };
}

/** How the call ended, or null while it has no result. An error is a question cancelled or rejected. */
function replyOf(item: ChatItem, questions: Question[]): Reply | null {
  if (item.kind !== 'tool' || item.result === undefined) return null;
  if (item.error) return { state: 'cancelled', answers: [] };
  const { result } = item;
  const answers = questions.map((question) => answerOf(question, rawAnswer(result, question.text)));
  const answered = answers.some((answer) => answer.chosen.length || answer.written);
  return { state: answered ? 'answered' : 'unanswered', answers };
}

export {
  questionsOf,
  replyOf,
};
