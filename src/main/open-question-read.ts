// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question a session's agent still waits on (Claude Code's AskUserQuestion,
// OpenCode's question), read from the end of its transcript, on the transcript
// worker (transcript-ops.ts): open while it has no result and nothing was said
// after it. For the list of them in the notification center (open-questions.ts).

import fs from 'fs';
import { questionsOf, replyOf } from '../../shared/src/chat/questions';
import { Transcript, type ChatItem } from '../../shared/src/chat/transcript';
import { fieldsIn } from '../common/unknown-values';
import { readFromEnd, type TranscriptHarness } from './transcript-reader';

/** `text` is the first question of the call and `more` how many others it asks; `at` is when it was asked. */
interface FoundQuestion {
  callId: string;
  text: string;
  more: number;
  at: number;
}

/** `question` is absent when the file is as it was at `stamp`: what was found then holds. */
interface QuestionRead {
  stamp: string;
  question?: FoundQuestion | null;
}

/** The entry of a question may carry the time the session was opened, give or take this. */
const CLOCK_SLACK_MS = 1000;

const SAID = new Set<ChatItem['kind']>(['user', 'assistant', 'command', 'compact']);

/** What says whether a question waits: the questions themselves, and the conversation going on. */
const decides = (item: ChatItem): boolean => SAID.has(item.kind) || (item.kind === 'tool' && item.name === 'AskUserQuestion');

// A subagent's lines are no part of the session's conversation, and Transcript keeps them.
const itemsOf = (entries: unknown[]): ChatItem[] => new Transcript().add(entries.filter((entry) => !fieldsIn(entry).isSidechain));

/** The question waiting in these items; one asked before `since`, when the session was opened, is not of this run. */
function questionIn(items: ChatItem[], since: number): FoundQuestion | null {
  const last = items.findLast(decides);
  const questions = last && questionsOf(last);
  const first = questions?.[0];
  if (!last || !questions || !first || replyOf(last, questions)) return null;
  const at = Date.parse(last.time ?? '');
  if (Number.isNaN(at) || at < since - CLOCK_SLACK_MS) return null;
  return { callId: last.id, text: first.text, more: questions.length - 1, at };
}

const openQuestionOf = (entries: unknown[], since: number): FoundQuestion | null => questionIn(itemsOf(entries), since);

type DatabaseHarness = TranscriptHarness & Required<Pick<TranscriptHarness, 'readEntriesSince'>>;

const inDatabase = (harness: TranscriptHarness): harness is DatabaseHarness => typeof harness.readEntriesSince === 'function';

/** A database is read whole, when the mark of its messages is not `stamp`; with no mark, every time. */
function fromDatabase(harness: DatabaseHarness, row: unknown, since: number, stamp: string): QuestionRead {
  // Before the read, as for a file.
  const now = harness.messagesStamp?.(fieldsIn(row)) ?? '';
  if (now && now === stamp) return { stamp };
  return { stamp: now, question: openQuestionOf(harness.readEntriesSince(row, 0).entries, since) };
}

/**
 * The open question of a session's transcript. It is read only when it is not as
 * it was at `stamp`; a file, from its end.
 */
async function readOpenQuestion(harness: TranscriptHarness, row: unknown, since: number, stamp: string): Promise<QuestionRead> {
  if (inDatabase(harness)) return fromDatabase(harness, row, since, stamp);
  const file = harness.transcriptPath(row);
  // Before the read: what is written meanwhile is read the next time.
  const { size, mtimeMs } = await fs.promises.stat(file);
  const now = `${size}:${mtimeMs}`;
  if (now === stamp) return { stamp };
  // Wrapped, so that "no question" ends the search: readFromEnd goes on for undefined and null.
  const enough = (entries: unknown[]) => {
    const items = itemsOf(harness.toViewerEntries(entries));
    return items.some(decides) ? { question: questionIn(items, since) } : undefined;
  };
  const whole = (entries: unknown[]) => ({ question: openQuestionOf(harness.toViewerEntries(entries), since) });
  return { stamp: now, ...(await readFromEnd(file, enough, whole, false)) };
}

export { openQuestionOf, readOpenQuestion };
export type { FoundQuestion, QuestionRead };
