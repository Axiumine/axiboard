// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of side questions (/btw). Claude Code shows them and writes them
// nowhere; a SubagentStop hook gets them (btw-hook.ts), and they are kept here
// in a file of our own, one JSON line each.
//
// Claude Code does not document this. What is known of it, from its behaviour:
// the side question's agent has no type and writes no transcript, and so do the
// agents behind prompt suggestions, which only run once a turn has ended and
// carry that turn's prompt id. A side question carries the id of the turn that
// runs, or a new one while nothing runs.

import fs from 'fs';
import path from 'path';
import { fieldsOf } from '../common/unknown-values';
import { sideQuestionReader } from './side-questions';

export const ANSWERS_FILE_NAME = 'btw-answers.jsonl';

// How long after it was asked a question may still get its answer.
const ANSWER_WITHIN_MS = 10 * 60 * 1000;

/** What Claude Code gives a SubagentStop hook, as far as it is read here. */
export interface HookInput {
  hook_event_name?: unknown;
  session_id?: unknown;
  transcript_path?: unknown;
  prompt_id?: unknown;
  agent_type?: unknown;
  agent_transcript_path?: unknown;
  last_assistant_message?: unknown;
}

export interface SavedAnswer {
  sessionId: string;
  /** The question's time in the history: what tells one question from another. */
  askedAt: string;
  question: string;
  answer: string;
  answeredAt: string;
}

const lines = (file: string): string[] => {
  try { return fs.readFileSync(file, 'utf8').split('\n'); } catch { return []; }
};

/** What is read back of a saved answer. */
export type ReadAnswer = Pick<SavedAnswer, 'sessionId' | 'askedAt' | 'answer'>;

function isAnswer(row: unknown): row is ReadAnswer {
  const { sessionId, askedAt, answer } = fieldsOf(row);
  return typeof sessionId === 'string' && typeof askedAt === 'string' && typeof answer === 'string';
}

/** The saved answers of a file; a missing or unreadable one has none. */
export function readAnswers(file: string): ReadAnswer[] {
  const answers: ReadAnswer[] = [];
  for (const line of lines(file)) {
    try {
      const row: unknown = JSON.parse(line);
      if (isAnswer(row)) answers.push(row);
    } catch {}
  }
  return answers;
}

/** How a reply that ends a turn says it stopped. */
const TURN_ENDS = new Set<unknown>(['end_turn', 'stop_sequence']);

/** Whether the turn of a prompt id has had its last reply. One the transcript does not know has not run. */
function turnEnded(transcript: string, promptId: string): boolean {
  let found = false;
  let ended = false;
  for (const line of lines(transcript)) {
    let entry: Record<string, unknown>;
    try { entry = fieldsOf(JSON.parse(line)); } catch { continue; }
    if (entry.type === 'user' && entry.promptId === promptId) {
      found = true;
      ended = false;
    } else if (found && entry.type === 'assistant' && TURN_ENDS.has(fieldsOf(entry.message).stop_reason)) {
      ended = true;
    }
  }
  return ended;
}

/** Save what a hook was given, when it is the answer of a side question still without one. */
export function recordSideAnswer(input: HookInput, { historyFile, answersFile, now = Date.now() }: { historyFile: string; answersFile: string; now?: number }): boolean {
  const { hook_event_name: event, session_id: sessionId, agent_transcript_path: own } = input;
  const answer = typeof input.last_assistant_message === 'string' ? input.last_assistant_message.trim() : '';
  if (event !== 'SubagentStop' || input.agent_type || !answer || typeof sessionId !== 'string') return false;
  if (typeof own === 'string' && fs.existsSync(own)) return false;
  const answered = new Set(readAnswers(answersFile).filter((a) => a.sessionId === sessionId).map((a) => a.askedAt));
  const asked = sideQuestionReader(historyFile)(sessionId)
    .filter((q) => !answered.has(q.timestamp) && now - Date.parse(q.timestamp) <= ANSWER_WITHIN_MS)
    .at(-1);
  if (!asked) return false;
  if (typeof input.transcript_path === 'string' && typeof input.prompt_id === 'string' && turnEnded(input.transcript_path, input.prompt_id)) return false;
  const row: SavedAnswer = { sessionId, askedAt: asked.timestamp, question: asked.question, answer, answeredAt: new Date(now).toISOString() };
  fs.mkdirSync(path.dirname(answersFile), { recursive: true });
  fs.appendFileSync(answersFile, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  return true;
}
