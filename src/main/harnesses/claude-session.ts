// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The row of a Claude Code session, read out of its transcript in bounded chunks and, where the file only grew, from
// where the cached row stopped (claude.ts is the harness).

import { closeSync, fstatSync, openSync, readSync, type Stats } from 'node:fs';
import { basename } from 'node:path';
import { createHash } from 'node:crypto';
import { scanLines } from '../jsonl-scan';
import { emptyMessageWindows, pushMessageWindow, messageWindowColumns, parseMessageWindows } from '../message-windows';
import { present } from '../../common/present';
import type { SessionRow } from './types';
import type { ContentBlock, ParseState, Reading, TranscriptEntry } from './claude-transcript-types';

/** The id of the Claude harness, which its rows are cached under. */
const id = 'claude';

const HEAD_BYTES = 4096; // guard window for append-only transcripts

function hashHead(fd: number, stat: Stats): string {
  const n = Math.min(HEAD_BYTES, stat.size);
  if (n === 0) return '';
  const buf = Buffer.allocUnsafe(n);
  if (readSync(fd, buf, 0, n, 0) !== n) throw new Error('JSONL head changed during read');
  // Version the state: v2 cached capped text and included non-conversation records.
  // Rebuild those rows only when their transcript next changes.
  // Include file identity so an atomic replacement with the same prefix resets.
  return (
    'v3:' +
    // eslint-disable-next-line sonarjs/hashing -- a short fingerprint that tells two versions of a transcript apart, not a security use; another algorithm would reread every cached one
    createHash('sha1') // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- a short content fingerprint to tell versions apart, not a security use
      .update(`${stat.dev}:${stat.ino}:`)
      .update(buf)
      .digest('hex')
  );
}

/** Accumulator. Every field is either a first-occurrence or a running total,
 *  which is what makes resuming mid-file valid. */
function emptyState(): ParseState {
  return { summary: '', messageCount: 0, textParts: [], windows: emptyMessageWindows(), slug: null, customTitle: null, aiTitle: null, firstTimestamp: null, lastTimestamp: null, pullRequests: new Set() };
}

function stateFrom(prev: SessionRow): ParseState {
  return {
    ...emptyState(),
    summary: prev.summary || '',
    messageCount: prev.messageCount || 0,
    textParts: prev.textContent ? [prev.textContent] : [],
    windows: parseMessageWindows(prev),
    slug: prev.slug || null,
    customTitle: prev.customTitle || null,
    aiTitle: prev.aiTitle || null,
    firstTimestamp: prev.firstTimestamp || null,
    lastTimestamp: prev.lastTimestamp || null,
  };
}

/** The entry a line of a transcript holds; undefined when it is not JSON. */
function entryOf(line: string): TranscriptEntry | undefined {
  try {
    return JSON.parse(line) as TranscriptEntry;
  } catch {
    return undefined;
  }
}

/** Widens the span of the session to the time of an entry. */
function noteTimes(entry: TranscriptEntry, st: ParseState): void {
  if (!entry.timestamp) return;
  if (!st.firstTimestamp || entry.timestamp < st.firstTimestamp) st.firstTimestamp = entry.timestamp;
  if (!st.lastTimestamp || entry.timestamp > st.lastTimestamp) st.lastTimestamp = entry.timestamp;
}

/** Keeps the names an entry gives the session, and the pull requests it links. */
function noteMarks(entry: TranscriptEntry, st: ParseState): void {
  if (entry.slug && !st.slug) st.slug = entry.slug;
  if (entry.type === 'custom-title' && entry.customTitle) st.customTitle = entry.customTitle;
  if (entry.type === 'ai-title' && entry.aiTitle) st.aiTitle = entry.aiTitle;
  if (entry.type === 'pr-link' && entry.prUrl) st.pullRequests.add(entry.prUrl);
}

function isConversationEntry(entry: TranscriptEntry): boolean {
  return entry.type === 'user' || entry.type === 'assistant' || (entry.type === 'message' && (entry.role === 'user' || entry.role === 'assistant'));
}

function isFromUser(entry: TranscriptEntry): boolean {
  return entry.type === 'user' || (entry.type === 'message' && entry.role === 'user');
}

/** The text of a message: itself, its content, or the text blocks of its content. */
function textOf(msg: TranscriptEntry['message']): string {
  if (typeof msg === 'string') return msg;
  if (typeof msg?.content === 'string') return msg.content;
  if (!Array.isArray(msg?.content)) return '';
  return msg.content
    .filter((block): block is ContentBlock => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
}

/** What a user's message says of the session: empty for a local command. */
function summaryOf(text: string): string {
  // Skip local command messages (! prefix) — use the next real user message.
  // They start with one of these tags; a prompt may quote them anywhere else.
  if (!text || /^\s*<(bash-input|bash-stdout|local-command-caveat)>/.test(text)) return '';
  // Use scheduled task name if present
  const taskMatch = /<scheduled-task\s+name="([^"]+)"/.exec(text);
  return taskMatch ? 'Scheduled: ' + present(taskMatch[1], 'the name of the scheduled task') : text.slice(0, 120);
}

function applyLine(line: string, st: ParseState): void {
  const entry = entryOf(line);
  if (entry === undefined) return;

  noteTimes(entry, st);
  noteMarks(entry, st);

  const isConversationMessage = isConversationEntry(entry);
  if (isConversationMessage) st.messageCount++;

  const text = textOf(entry.message);
  if (!st.summary && isFromUser(entry)) st.summary = summaryOf(text);

  // Search every conversation text block without tools, thinking, or bookkeeping.
  if (isConversationMessage && text) {
    st.textParts.push(text);
    pushMessageWindow(st.windows, text);
  }
}

/** Whether a cached row is of this transcript, with the head it has now. */
function sameTranscript(prev: SessionRow, { sessionId, filePath, headHash }: Reading): boolean {
  return prev.runtime === id && prev.sessionId === sessionId && prev.sessionFile === filePath && prev.headHash === headHash;
}

/** Whether the file has more after what the row was read up to, or nothing changed. */
function readUpTo(prev: SessionRow, stat: Stats): boolean {
  const bytes = Number(prev.indexedBytes);
  // A row cached before the message windows existed is read once from the start.
  // fileMtime is the ISO string here (SessionRow types it as a number).
  return typeof prev.headTexts === 'string' && Number.isSafeInteger(prev.indexedBytes) && bytes > 0 && bytes <= stat.size && (bytes < stat.size || prev.fileMtime === stat.mtime.toISOString());
}

/** The cached row a read goes on from, or null to read the transcript from its start. */
function resumable(prev: SessionRow | null, reading: Reading): SessionRow | null {
  return prev && reading.headHash && sameTranscript(prev, reading) && readUpTo(prev, reading.stat) ? prev : null;
}

/** The session as it is cached, from what was accumulated. */
function rowOf(st: ParseState, { sessionId, folder, projectPath, filePath, stat, headHash }: Reading, scanned: { indexedBytes: number; bytesRead: number }) {
  const fileMtime = stat.mtime.toISOString();
  return {
    sessionId,
    folder,
    projectPath,
    runtime: id,
    sessionFile: filePath,
    summary: st.summary,
    firstPrompt: st.summary,
    created: st.firstTimestamp || stat.birthtime.toISOString(),
    modified: st.lastTimestamp || fileMtime,
    fileMtime, // an ISO string, see readUpTo
    messageCount: st.messageCount,
    textContent: st.textParts.join('\n'),
    ...messageWindowColumns(st.windows),
    slug: st.slug,
    customTitle: st.customTitle,
    aiTitle: st.aiTitle,
    pullRequests: [...st.pullRequests],
    firstTimestamp: st.firstTimestamp,
    lastTimestamp: st.lastTimestamp,
    headHash,
    ...scanned,
  };
}

/** Whether the file lost bytes, or was rewritten in place, while it was read. */
function changedUnder(after: Stats, before: Stats): boolean {
  return after.size < before.size || (after.size === before.size && after.mtimeMs !== before.mtimeMs);
}

/** The row of an open transcript, read from where the cached one stopped when it can be. */
function rowFromOpen(fd: number, of: Omit<Reading, 'stat' | 'headHash'>, prev: SessionRow | null): SessionRow | null {
  const stat = fstatSync(fd);
  const reading: Reading = { ...of, stat, headHash: hashHead(fd, stat) };
  const cached = resumable(prev, reading);
  const st = cached ? stateFrom(cached) : emptyState();
  const start = cached ? Number(cached.indexedBytes) : 0;
  // Hash and scan the same descriptor and only the size captured above.
  // Concurrent appends are left for the next pass; read errors return null
  // rather than saving partial metadata under a supposedly up-to-date mtime.
  const { consumed, read, tail } = scanLines(fd, start, (line: string) => applyLine(line, st), stat.size);
  if (tail) applyLine(tail, st);
  if (changedUnder(fstatSync(fd), stat)) return null;
  if (!st.summary || st.messageCount < 1) return null;
  // A complete JSON value without a newline is displayed but cannot be
  // accumulated safely: re-read it next time instead of double-counting it.
  return rowOf(st, reading, { indexedBytes: tail ? 0 : consumed, bytesRead: read + Math.min(HEAD_BYTES, stat.size) });
}

/** Closes a transcript: a close that fails changes nothing of what was read. */
function closeQuietly(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    // Nothing to do with it: the descriptor is given up either way.
  }
}

/**
 * Parse metadata in bounded chunks. A cached row lets append-only transcripts
 * resume at the previous newline instead of re-reading their entire history.
 * Head changes, replacement, truncation, or a changed file with no growth reset
 * the accumulator. In-place edits beyond the head while also growing the file
 * are outside this append-only contract; a full re-index is needed for those.
 */
function readSessionFile(filePath: string, folder: string, projectPath: string | null, prev: SessionRow | null = null): SessionRow | null {
  const sessionId = basename(filePath, '.jsonl');
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'r');
    return rowFromOpen(fd, { sessionId, filePath, folder, projectPath }, prev);
  } catch {
    return null;
  } finally {
    if (fd !== null) closeQuietly(fd);
  }
}

export { id, entryOf, readSessionFile };
