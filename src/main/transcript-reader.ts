// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Read a transcript a bit at a time: only the lines written since the last
// read. The cursor is a byte offset just past the last complete line, so a
// line the CLI is still writing is left for the next read. The files reach
// hundreds of megabytes: they are read in pieces and parsed a line at a time.

import fs from 'fs';
import { cleanText } from '../../shared/src/chat/transcript';
import { parseLines } from './transcript-lines';
import { present } from '../common/present';
import { isRecord } from '../common/unknown-values';

/** A block of a message's content, as far as the reader looks at it. */
interface ContentBlock {
  type?: string;
  text?: unknown;
}

/** An entry of a transcript, as far as the reader looks at it. */
export interface TranscriptEntry {
  type?: string;
  isMeta?: boolean;
  message?: { role?: string; content?: string | ContentBlock[] | null } | null;
  [key: string]: unknown;
}

/** What a read of a transcript gives: the entries, the cursor for the next read, and whether it started over. */
export interface TranscriptRead<E = unknown> {
  entries: E[];
  cursor: number;
  reset: boolean;
}

/** A part of the conversation: its entries, where they start, and how many messages come first. */
export interface ConversationPart {
  entries: TranscriptEntry[];
  before: number;
  earlier: number;
}

/** What readViewerEntriesSince asks of a harness. */
export interface TranscriptHarness {
  readEntriesSince?: (row: unknown, cursor: number) => TranscriptRead<TranscriptEntry>;
  messagesStamp?: (row: Record<string, unknown>) => string;
  transcriptPath: (row: unknown) => string;
  toViewerEntries: (entries: unknown[]) => TranscriptEntry[];
}

/**
 * The parsed entries after `cursor`, and the cursor for the next read. When
 * the file is shorter than the cursor (it was rewritten), reading starts over
 * from the top and `reset` is true. The file is read in pieces, a line at a
 * time: only the entries stay in memory, and the caller goes on between reads.
 * `upTo`: where to stop, before the end of the file.
 */
export async function readTranscriptSince(filePath: string, cursor: number = 0, upTo: number = Infinity): Promise<TranscriptRead> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const size = Math.min((await handle.stat()).size, upTo);
    let start = Number.isInteger(cursor) && cursor >= 0 ? cursor : 0;
    let reset = false;
    if (start > size) {
      start = 0;
      reset = true;
    }
    if (start === size) return { entries: [], cursor: start, reset };
    const { entries, end } = await parseLines(handle, start, size, { label: filePath });
    return { entries, cursor: end, reset };
  } finally {
    await handle.close();
  }
}

/**
 * Every entry of a transcript, to its end: the text after the last newline
 * counts as a line when it parses. Read in pieces, as readTranscriptSince.
 */
export async function readTranscriptEntries(filePath: string): Promise<unknown[]> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    return (await parseLines(handle, 0, size, { unterminated: true, label: filePath })).entries;
  } finally {
    await handle.close();
  }
}

/** How much of the end of a file the first window holds; each next one is four times larger. */
const FIRST_WINDOW_BYTES = 256 * 1024;

/**
 * Asks `enough` about the entries at the end of a transcript: the last window's
 * worth, then four times more, until it has an answer (`bytes` is the size of
 * the window asked about, `cursor` where its last whole line ends), or the window is the whole file and `whole` answers. With `unterminated` the text after the last
 * newline counts as a line, as when a transcript is read whole to its end;
 * without it, as when it is read from a cursor, it waits for its newline.
 */
export async function readFromEnd<T>(filePath: string, enough: (entries: unknown[], bytes: number, cursor: number) => T | undefined, whole: (entries: unknown[], cursor: number) => T, unterminated: boolean): Promise<T> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    const window = async (bytes: number): Promise<T> => {
      const from = Math.max(0, size - bytes);
      // A window that starts inside a file starts one byte early, and leaves out the line that byte is in:
      // what is left is whole lines.
      const { entries, end } = await parseLines(handle, Math.max(0, from - 1), size, { skipFirst: from > 0, unterminated, label: filePath });
      if (from === 0) return whole(entries, end);
      return enough(entries, bytes, end) ?? (await window(bytes * 4));
    };
    return await window(FIRST_WINDOW_BYTES);
  } finally {
    await handle.close();
  }
}

/**
 * The viewer entries of a cached session written after `cursor`, for any CLI:
 * read from its transcript file and mapped by the harness, or, for a CLI that
 * keeps its sessions in a database, asked of the harness itself. The cursor is
 * opaque to callers either way: a byte offset, or the harness's own position.
 */
export async function readViewerEntriesSince(harness: TranscriptHarness, row: unknown, cursor: number = 0): Promise<TranscriptRead<TranscriptEntry>> {
  if (typeof harness.readEntriesSince === 'function') return harness.readEntriesSince(row, cursor || 0);
  const read = await readTranscriptSince(harness.transcriptPath(row), cursor || 0);
  return { entries: harness.toViewerEntries(read.entries), cursor: read.cursor, reset: read.reset };
}

// --- Parts of a conversation ---
// A transcript also holds what the CLI writes for itself (data-flow records,
// titles, modes…), hundreds in a row at times. Parts are cut from the
// conversation alone, so one is never made only of entries no view shows.

/**
 * The most the entries of one answer hold, in bytes of their JSON. A device decrypts an answer and lays it out in one
 * go, and gets it whole or not at all: a transcript of hundreds of megabytes, sent as one, ended the app for lack of memory.
 */
export const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

/** Where the entries up to `end` start, from `start` on, to hold `maxBytes` at most. The last one is in, whatever its size. */
export function startWithin(entries: readonly unknown[], start: number, end: number, maxBytes: number = MAX_ANSWER_BYTES): number {
  let from = end;
  for (let bytes = 0; from > start; from--) {
    bytes += Buffer.byteLength(JSON.stringify(entries[from - 1]));
    if (bytes > maxBytes && from < end) break;
  }
  return from;
}

/** A line of a transcript that is an object: what is read of it is looked at where it is read. */
export const isEntry = (value: unknown): value is TranscriptEntry => isRecord(value);

/** Whether a viewer entry belongs to the conversation: its messages, tool calls and their results. */
export function isConversationEntry(entry: TranscriptEntry | null | undefined): boolean {
  return !!entry && (entry.type === 'user' || entry.type === 'assistant') && !entry.isMeta;
}

/**
 * Whether an entry is a message, the user's or the agent's: something to read,
 * as the chat shows it. Tool calls, their results, thinking and a command's
 * output are not.
 */
export function isMessageEntry(entry: TranscriptEntry): boolean {
  const content = entry.message?.content;
  // A transcript is a file: a block of it may be nothing.
  const blocks: (ContentBlock | null | undefined)[] | null | undefined = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  if (!Array.isArray(blocks)) return false;
  return blocks.some((block) => {
    if (block?.type === 'image') return true;
    if (block?.type !== 'text' || typeof block.text !== 'string') return false;
    if (entry.type === 'user' && /<local-command-stdout>/.test(block.text)) return false;
    return !!cleanText(block.text);
  });
}

/**
 * The conversation's entries from `start` to `end`. `before` is where they
 * start, for conversationBefore: a place counted from the beginning, so what
 * is written later does not move it. `earlier` is how many messages come first.
 */
function conversationPart(conversation: TranscriptEntry[], start: number, end: number): ConversationPart {
  return {
    entries: conversation.slice(start, end),
    before: start,
    earlier: conversation.slice(0, start).filter(isMessageEntry).length,
  };
}

/** The last `count` entries of the conversation, or fewer when they are more than `maxBytes`. */
export function conversationTail(entries: TranscriptEntry[], count: number, maxBytes?: number): ConversationPart {
  const conversation = entries.filter(isConversationEntry);
  const end = conversation.length;
  return conversationPart(conversation, startWithin(conversation, Math.max(0, end - count), end, maxBytes), end);
}

/** The last `count` messages before the place `before`, with the tool calls between them, or fewer when they are more than `maxBytes`. */
export function conversationBefore(entries: TranscriptEntry[], before: number, count: number, maxBytes?: number): ConversationPart {
  const conversation = entries.filter(isConversationEntry);
  const end = Math.min(before, conversation.length);
  let start = end;
  for (let found = 0; start > 0 && found < count;) {
    start--;
    if (isMessageEntry(present(conversation[start], 'message'))) found++;
  }
  return conversationPart(conversation, startWithin(conversation, start, end, maxBytes), end);
}
