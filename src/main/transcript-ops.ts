// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reads of a session's transcript that a viewer, a phone or a tool asks
// for, run in the transcript worker (workers/read-conversation.ts, asked
// through transcript-reads.ts): a transcript reaches hundreds of megabytes, and
// reading it on the main thread freezes every window and terminal. Only the part
// asked for goes back to the main thread.

import { readActionText, type ActionText, type MessagesSource } from './activity/read-action';
import { readContextUsage, type ContextHarness } from './context-usage-read';
import { readOpenQuestion } from './open-question-read';
import { readPendingCalls } from './pending-calls-read';
import { lastAssistantMessage } from './session-preview';
import type { ConversationPart, TranscriptEntry, TranscriptHarness, TranscriptRead } from './transcript-reader';
import { ConversationCounts } from './conversation-counts';
import { conversationBefore, conversationTail, isConversationEntry, isEntry, isMessageEntry, readFromEnd, readTranscriptEntries, readViewerEntriesSince, startWithin } from './transcript-reader';

/**
 * A cached session, as far as the reads go: its CLI, and what the CLIs read of a
 * row to find a transcript (the path Claude and Codex keep, the id OpenCode asks
 * its database for). A cached row also holds the text of the session, which the
 * worker does not need.
 */
interface TranscriptRow {
  runtime?: string;
  sessionId?: string;
  folder?: string;
  sessionFile?: string | null;
}

/** One read: what to do, for which session, and what it needs. */
interface TranscriptRequest {
  op: string;
  row: TranscriptRow;
  cursor?: number;
  count?: number;
  before?: number;
  messages?: number;
  /** For place: how many entries of the conversation end at `cursor`, and how many of them are messages. */
  shown?: number;
  /** For since, tail, end and before: the most the answer holds, when it is less than transcript-reader.ts's own. */
  maxBytes?: number;
  action?: { path: string; callId: string };
  /** For openQuestion: when the session was opened, and the stamp of the file at the last read. */
  since?: number;
  stamp?: string;
}

/** A CLI's harness as the reads use it: a database one also reads its messages, for the tool calls. */
type SessionHarness = TranscriptHarness & MessagesSource & Pick<ContextHarness, 'readContextMessages'>;

/** The entries at the end of a transcript, and whether they are all of it. */
interface RecentEntries {
  entries: unknown[];
  complete: boolean;
}

/** What was written since a cursor; `before` and `earlier` too when it is the end of the conversation in place of all of it. */
type SinceRead = TranscriptRead<TranscriptEntry> & Partial<ConversationPart>;

type Op = (harness: SessionHarness, request: TranscriptRequest) => Promise<unknown>;

/** The entries of a CLI that keeps its sessions in a database, which reads them itself; null for one that writes files. */
function databaseEntries(harness: TranscriptHarness, row: TranscriptRow): TranscriptEntry[] | null {
  return typeof harness.readEntriesSince === 'function' ? harness.readEntriesSince(row, 0).entries : null;
}

/** How many messages the entries hold, as the viewer counts them. */
const messagesIn = (entries: readonly (TranscriptEntry | null | undefined)[]): number => entries.filter((entry) => !!entry && isMessageEntry(entry)).length;

/** Every viewer entry of the session (the transcript viewer). */
async function allEntries(harness: TranscriptHarness, { row }: TranscriptRequest): Promise<unknown[]> {
  return databaseEntries(harness, row) ?? harness.toViewerEntries(await readTranscriptEntries(harness.transcriptPath(row)));
}

/** The end of a conversation, without where it is in it; `messages`: how many of its entries are messages, for place. */
interface ConversationEnd {
  entries: TranscriptEntry[];
  cursor: number;
  messages: number;
}

/** Where the end of a conversation starts, and how many messages come before it. */
type Place = Pick<ConversationPart, 'before' | 'earlier'>;

const counts = new ConversationCounts();

/** Whether a CLI's transcript is the conversation line by line: a part of the file is then that part of the conversation. */
const isPlain = (harness: TranscriptHarness): boolean => {
  const none: unknown[] = [];
  return typeof harness.readEntriesSince !== 'function' && harness.toViewerEntries(none) === none;
};

/** The last `count` entries of the conversation, from the end of the file: only as much of it is read as they take, whatever its size. */
function plainEnd(path: string, count: number, maxBytes?: number): Promise<ConversationEnd> {
  const cut = (conversation: TranscriptEntry[], cursor: number): ConversationEnd => {
    const end = conversation.length;
    const entries = conversation.slice(startWithin(conversation, Math.max(0, end - count), end, maxBytes), end);
    return { entries, cursor, messages: messagesIn(entries) };
  };
  const conversationOf = (entries: unknown[]) => entries.filter(isEntry).filter(isConversationEntry);
  const enough = (entries: unknown[], _bytes: number, cursor: number): ConversationEnd | undefined => {
    const conversation = conversationOf(entries);
    const { length } = conversation;
    // As many as asked for, or as many as an answer holds: a few entries with pictures in them can be most of a file.
    return length >= count || startWithin(conversation, 0, length, maxBytes) > 0 ? cut(conversation, cursor) : undefined;
  };
  return readFromEnd(path, enough, (entries, cursor) => cut(conversationOf(entries), cursor), false);
}

/** Where the `shown` entries that end at `cursor` start: what was counted before is not read again. */
async function placeOf(path: string, { cursor, shown, messages }: { cursor: number; shown: number; messages: number }): Promise<Place> {
  const counted = await counts.upTo(path, cursor);
  return { before: Math.max(0, counted.conversation - shown), earlier: Math.max(0, counted.messages - messages) };
}

/**
 * The last `count` entries of the conversation and the cursor, as soon as they are read: where they start is asked for apart
 * (place), as it takes the whole file the first time. A CLI whose transcript is no conversation line by line says it at once.
 */
async function end(harness: TranscriptHarness, request: TranscriptRequest): Promise<(ConversationPart & { cursor: number }) | ConversationEnd> {
  const { row, count, maxBytes } = request;
  return isPlain(harness) ? plainEnd(harness.transcriptPath(row), Number(count), maxBytes) : tail(harness, request);
}

const place = (harness: TranscriptHarness, { row, cursor, shown, messages }: TranscriptRequest): Promise<Place> => placeOf(harness.transcriptPath(row), { cursor: Number(cursor), shown: Number(shown), messages: Number(messages) });

/** The last `count` entries of the conversation, where they start, how many messages come before, and the cursor. */
async function tail(harness: TranscriptHarness, { row, count, maxBytes }: TranscriptRequest): Promise<ConversationPart & { cursor: number }> {
  if (isPlain(harness)) {
    const path = harness.transcriptPath(row);
    const { entries, cursor, messages } = await plainEnd(path, Number(count), maxBytes);
    return { entries, ...(await placeOf(path, { cursor, shown: entries.length, messages })), cursor };
  }
  const read = await readViewerEntriesSince(harness, row, 0);
  return { ...conversationTail(read.entries, Number(count), maxBytes), cursor: read.cursor };
}

/** The entries of a conversation that stand for all that was missed: as many as a phone's first look at one asks for. */
const CATCH_UP_ENTRIES = 500;

/**
 * The entries written after the cursor, and the cursor for the next read. When they are more than an answer may hold (a
 * device that was away while the session went on), the end of the conversation comes in their place, as a tail, with
 * `reset`: the reader starts over from it and asks for what comes before when it needs it.
 */
async function since(harness: TranscriptHarness, request: TranscriptRequest): Promise<SinceRead> {
  const { row, cursor, maxBytes } = request;
  const read = await readViewerEntriesSince(harness, row, cursor);
  if (startWithin(read.entries, 0, read.entries.length, maxBytes) === 0) return read;
  return { ...(await tail(harness, { ...request, count: CATCH_UP_ENTRIES })), reset: true };
}

/** The `count` messages before the place `before`, with the tool calls between them. */
async function before(harness: TranscriptHarness, { row, before: place, count, maxBytes }: TranscriptRequest): Promise<ConversationPart> {
  const read = await readViewerEntriesSince(harness, row, 0);
  return conversationBefore(read.entries, Number(place), Number(count), maxBytes);
}

/** The last thing the agent said, found from the end of the transcript: only as much of it is read as it takes. */
async function lastAssistant(harness: TranscriptHarness, { row }: TranscriptRequest): Promise<{ text: string; truncated: boolean }> {
  const own = databaseEntries(harness, row);
  if (own) return lastAssistantMessage(own);
  const lastOf = (entries: unknown[]) => lastAssistantMessage(harness.toViewerEntries(entries));
  const found = (entries: unknown[]) => {
    const last = lastOf(entries);
    return last.text ? last : undefined;
  };
  return readFromEnd(harness.transcriptPath(row), found, lastOf, true);
}

/**
 * The entries at the end of the transcript, from the first of at least
 * `messages` messages on, or all of it when it has fewer: for who reads the
 * latest turns of a conversation and asks again for more when it needs them.
 */
async function recent(harness: TranscriptHarness, { row, messages }: TranscriptRequest): Promise<RecentEntries> {
  const own = databaseEntries(harness, row);
  if (own) return { entries: own, complete: true };
  const enough = (entries: unknown[]): RecentEntries | undefined => {
    const viewer = harness.toViewerEntries(entries);
    return messagesIn(viewer) >= Number(messages) ? { entries: viewer, complete: false } : undefined;
  };
  return readFromEnd(harness.transcriptPath(row), enough, (entries) => ({ entries: harness.toViewerEntries(entries), complete: true }), false);
}

/** What one tool call was given and what it answered (activity/read-action.ts). */
function action(harness: SessionHarness, { row, action: wanted }: TranscriptRequest): Promise<ActionText> {
  if (!wanted) throw new Error('No tool call to read');
  return Promise.resolve(readActionText(harness, { ...wanted, cli: row.runtime ?? 'claude' }));
}

/** How many tokens the context holds now (context-usage-read.ts). */
const contextUsage: Op = (harness, { row }) => readContextUsage(harness, row);

/** The question the agent still waits on (open-question-read.ts). */
const openQuestion: Op = (harness, { row, since: opened, stamp }) => readOpenQuestion(harness, row, Number(opened), stamp ?? '');

/** The tool calls with no result yet (pending-calls-read.ts). */
const pendingCalls: Op = (harness, { row }) => readPendingCalls(harness, row);

const OPS: Record<string, Op> = { entries: allEntries, since, tail, end, place, before, lastAssistant, recent, action, contextUsage, openQuestion, pendingCalls };

/** Does one read, with the CLI of the session's row. */
function runTranscriptRequest(request: TranscriptRequest, harnessOf: (runtime: string | undefined) => SessionHarness): Promise<unknown> {
  const op = Object.hasOwn(OPS, request.op) ? OPS[request.op] : undefined;
  if (!op) return Promise.reject(new Error(`Unknown transcript read: ${request.op}`));
  return op(harnessOf(request.row.runtime), request);
}

export { runTranscriptRequest };
export type { ConversationEnd, Place, RecentEntries, SessionHarness, SinceRead, TranscriptRequest, TranscriptRow };
