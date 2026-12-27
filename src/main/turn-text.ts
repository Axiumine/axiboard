// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agent said at the end of the turn that just ended, for its alert
// (session-alerts.ts). Read from the transcript, on its worker, the same for
// every CLI. A CLI may write the answer a moment after it goes idle: it is
// looked for a few times, for a few seconds at most.

import { fieldsOf, isList } from '../common/unknown-values';
import { lastMessages } from './session-control';
import type { TranscriptReads } from './transcript-reads';
import type { TranscriptRow } from './transcript-ops';

/** The pauses between the looks. */
export const RETRY_AFTER_MS = [300, 700, 1500];
/** The alert does not wait longer than this, whatever the read does. */
export const DEADLINE_MS = 5000;
/** The messages read from the end of the transcript. */
const RECENT_MESSAGES = 20;
/** A CLI may stamp the turn's first record a moment before it says that it works. */
const SLACK_MS = 1000;

type Entry = NonNullable<NonNullable<Parameters<typeof lastMessages>[0]>[number]>;

export interface TurnTextDeps {
  /** The session's cached row; none while its transcript is not indexed. */
  row: (sessionId: string) => TranscriptRow | null | undefined;
  transcripts: Pick<TranscriptReads, 'recent'>;
  pause?: (ms: number) => Promise<void>;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
const isEntry = (value: unknown): value is Entry => !!value && typeof value === 'object';

/** The last `count` messages of the entries of a transcript that was read, as read_session gives them. */
export const messagesOf = (entries: unknown[], count: number, cli: string) => lastMessages(entries.filter(isEntry), count, cli);

/** Words, thought, a call of any tool or its result: a block of a type nobody knows yet says nothing of the turn. */
const KNOWN_BLOCK = /^(?:text|thinking|redacted_thinking|image)$|tool_use$|tool_result$/;
const knownBlocks = (content: readonly unknown[]) => content.map(fieldsOf).filter(({ type }) => KNOWN_BLOCK.test(String(type)));

/** An entry of the conversation itself, not one the CLI adds or a subagent's, nor one of unknown blocks alone. */
function isSaid(entry: Entry): boolean {
  const { type, isMeta, isSidechain, isCompactSummary, message } = fieldsOf(entry);
  const { content } = fieldsOf(message);
  if (isList(content) && content.length > 0 && knownBlocks(content).length === 0) return false;
  return (type === 'user' || type === 'assistant') && !isMeta && !isSidechain && !isCompactSummary;
}

/** The agent's words close the entry: a tool call, or its result, says that the answer is still to come. */
function isAnswer(entry: Entry): boolean {
  const { type, message } = fieldsOf(entry);
  const { content } = fieldsOf(message);
  if (type !== 'assistant') return false;
  return isList(content) ? knownBlocks(content).at(-1)?.type === 'text' : typeof content === 'string';
}

/** The answer of the turn that began at `since`; '' while it is not written. */
function answerOf(entries: Entry[], since: number, cli: string): string {
  const fresh = entries.filter((entry) => Date.parse(String(fieldsOf(entry).timestamp)) >= since - SLACK_MS);
  const last = fresh.filter(isSaid).at(-1);
  if (!last || !isAnswer(last)) return '';
  // An error that ended the turn says more alone than after what was written before it.
  const said = lastMessages(fieldsOf(last).isApiErrorMessage ? [last] : fresh, 1, cli).at(-1);
  return said?.role === 'assistant' ? said.text : '';
}

async function look({ row, transcripts }: TurnTextDeps, sessionId: string, since: number): Promise<string> {
  const known = row(sessionId);
  if (!known) return '';
  const { entries } = await transcripts.recent(known, RECENT_MESSAGES);
  return answerOf(entries.filter(isEntry), since, known.runtime ?? 'claude');
}

async function search(deps: TurnTextDeps, sessionId: string, since: number): Promise<string> {
  const pause = deps.pause ?? sleep;
  for (const wait of [0, ...RETRY_AFTER_MS]) {
    if (wait) await pause(wait);
    // A read that fails is tried again: the file may be being written.
    const found = await look(deps, sessionId, since).catch(() => '');
    if (found) return found;
  }
  return '';
}

export function createTurnText(deps: TurnTextDeps) {
  return function lastSaid(sessionId: string, since: number): Promise<string> {
    return new Promise((resolve) => {
      const deadline = setTimeout(() => resolve(''), DEADLINE_MS);
      deadline.unref();
      void search(deps, sessionId, since)
        .catch(() => '')
        .then((text) => {
          clearTimeout(deadline);
          resolve(text);
        });
    });
  };
}
