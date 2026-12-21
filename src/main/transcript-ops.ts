// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reads of a session's transcript that a viewer, a phone or a tool asks
// for, run in the transcript worker (workers/read-conversation.ts, asked
// through transcript-reads.ts): a transcript reaches hundreds of megabytes, and
// reading it on the main thread freezes every window and terminal. Only the part
// asked for goes back to the main thread.

import { readActionText, type ActionText, type MessagesSource } from './activity/read-action';
import { lastAssistantMessage } from './session-preview';
import type { ConversationPart, TranscriptEntry, TranscriptHarness, TranscriptRead } from './transcript-reader';
import { conversationBefore, conversationTail, isMessageEntry, readFromEnd, readTranscriptEntries, readViewerEntriesSince } from './transcript-reader';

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
  action?: { path: string; callId: string };
}

/** The entries at the end of a transcript, and whether they are all of it. */
interface RecentEntries {
  entries: unknown[];
  complete: boolean;
}

type Op = (harness: TranscriptHarness, request: TranscriptRequest) => Promise<unknown>;

/** The entries of a CLI that keeps its sessions in a database, which reads them itself; null for one that writes files. */
function databaseEntries(harness: TranscriptHarness, row: TranscriptRow): unknown[] | null {
  return typeof harness.readEntriesSince === 'function' ? harness.readEntriesSince(row, 0).entries : null;
}

/** How many messages the entries hold, as the viewer counts them. */
const messagesIn = (entries: unknown[]): number => entries.filter((entry) => !!entry && isMessageEntry(entry as TranscriptEntry)).length;

/** Every viewer entry of the session (the transcript viewer). */
async function allEntries(harness: TranscriptHarness, { row }: TranscriptRequest): Promise<unknown[]> {
  return databaseEntries(harness, row) ?? harness.toViewerEntries(await readTranscriptEntries(harness.transcriptPath(row)));
}

/** The entries written after the cursor, and the cursor for the next read. */
function since(harness: TranscriptHarness, { row, cursor }: TranscriptRequest): Promise<TranscriptRead> {
  return readViewerEntriesSince(harness, row, cursor);
}

/** The last `count` entries of the conversation, where they start, how many messages come before, and the cursor. */
async function tail(harness: TranscriptHarness, { row, count }: TranscriptRequest): Promise<ConversationPart & { cursor: number }> {
  const read = await readViewerEntriesSince(harness, row, 0);
  return { ...conversationTail(read.entries as TranscriptEntry[], count as number), cursor: read.cursor };
}

/** The `count` messages before the place `before`, with the tool calls between them. */
async function before(harness: TranscriptHarness, { row, before: place, count }: TranscriptRequest): Promise<ConversationPart> {
  const read = await readViewerEntriesSince(harness, row, 0);
  return conversationBefore(read.entries as TranscriptEntry[], place as number, count as number);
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
    return messagesIn(viewer) >= (messages as number) ? { entries: viewer, complete: false } : undefined;
  };
  return readFromEnd(harness.transcriptPath(row), enough, (entries) => ({ entries: harness.toViewerEntries(entries), complete: true }), false);
}

/** What one tool call was given and what it answered (activity/read-action.ts). */
function action(harness: TranscriptHarness, { row, action: wanted }: TranscriptRequest): Promise<ActionText> {
  return Promise.resolve(readActionText(harness as MessagesSource, { ...wanted as { path: string; callId: string }, cli: row.runtime ?? 'claude' }));
}

const OPS: Record<string, Op> = { entries: allEntries, since, tail, before, lastAssistant, recent, action };

/** Does one read, with the CLI of the session's row. */
function runTranscriptRequest(request: TranscriptRequest, harnessOf: (runtime: string | undefined) => TranscriptHarness): Promise<unknown> {
  const op = Object.hasOwn(OPS, request.op) ? OPS[request.op] : undefined;
  if (!op) return Promise.reject(new Error(`Unknown transcript read: ${request.op}`));
  return op(harnessOf(request.row.runtime), request);
}

export { runTranscriptRequest };
export type { RecentEntries, TranscriptRequest, TranscriptRow };
