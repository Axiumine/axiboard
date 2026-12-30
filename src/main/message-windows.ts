// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first and last texts of a conversation, for "Search in messages" in the
// session overview and for the last message a closed card shows.
//
// The harnesses push every conversation text (user and agent, in order, the
// same texts as the full-text index) into a pair of windows: the head fills
// once with the first MESSAGE_WINDOW texts, the tail slides over the last
// MESSAGE_WINDOW. session_cache keeps both as JSON (headTexts, tailTexts), so
// an appended transcript moves its tail without being read again from the
// start. No database or files of its own: searchMessageWindows is handed db.js.
import { isList } from '../common/unknown-values';

export const MESSAGE_WINDOW = 20;
export const MESSAGE_TEXT_MAX = 8000;
// Under this many characters a query finds no message, as with the trigram index.
const MESSAGE_SEARCH_MIN = 3;

/** The first and last texts of a conversation. */
export interface MessageWindows {
  head: string[];
  tail: string[];
}

/** A cached session row as far as the windows go: the JSON columns of session_cache. */
export interface MessageWindowRow {
  sessionId?: string;
  headTexts?: unknown;
  tailTexts?: unknown;
}

/** Which end of the conversation to look at, and how many texts of it. */
export interface MessageWindowOptions {
  which?: string;
  n?: unknown;
}

/** The part of db.js that searchMessageWindows reads. */
export interface MessageWindowDb {
  matchSessionBodyIds: (query: unknown) => string[] | null;
  getMessageWindows: (ids?: string[]) => MessageWindowRow[];
  getUnindexedSessionIds: () => string[];
}

/** `text` cut at `max` characters, never between the two halves of a surrogate pair. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

export function emptyMessageWindows(): MessageWindows {
  return { head: [], tail: [] };
}

/** Add one conversation text to `windows` ({ head, tail }), in place. */
export function pushMessageWindow(windows: MessageWindows, text: unknown): MessageWindows {
  if (typeof text !== 'string' || !text) return windows;
  const kept = cut(text, MESSAGE_TEXT_MAX);
  if (windows.head.length < MESSAGE_WINDOW) windows.head.push(kept);
  windows.tail.push(kept);
  if (windows.tail.length > MESSAGE_WINDOW) windows.tail.splice(0, windows.tail.length - MESSAGE_WINDOW);
  return windows;
}

/** The windows of every text of a conversation read whole (Codex, OpenCode). */
export function messageWindowsOf(texts: Iterable<unknown, unknown, unknown>): MessageWindows {
  const windows = emptyMessageWindows();
  for (const text of texts) pushMessageWindow(windows, text);
  return windows;
}

/** The session_cache columns for `windows`. */
export function messageWindowColumns(windows: MessageWindows): { headTexts: string; tailTexts: string } {
  return { headTexts: JSON.stringify(windows.head), tailTexts: JSON.stringify(windows.tail) };
}

function parseTexts(json: unknown): string[] {
  if (typeof json !== 'string') return [];
  try {
    const texts: unknown = JSON.parse(json);
    return isList(texts) ? texts.filter((text): text is string => typeof text === 'string') : [];
  } catch {
    return [];
  }
}

/** The windows a cached row stored; a column missing or not parsing counts as empty. */
export function parseMessageWindows(row: MessageWindowRow | null | undefined): MessageWindows {
  return { head: parseTexts(row?.headTexts), tail: parseTexts(row?.tailTexts) };
}

/** `query` as text, whatever was sent: '' for none. */
function queryText(query: unknown): string {
  const sent: unknown = query ?? '';
  return String(sent);
}

/**
 * Does `query` appear in the first (`which: 'first'`) or last (`'last'`) `n`
 * texts? Literal and case-insensitive; a query under MESSAGE_SEARCH_MIN
 * characters, once trimmed, matches nothing.
 */
export function matchesMessageWindow(windows: MessageWindows, query: unknown, { which, n }: MessageWindowOptions = {}): boolean {
  const q = queryText(query).trim().toLowerCase();
  if (q.length < MESSAGE_SEARCH_MIN) return false;
  const count = Math.min(MESSAGE_WINDOW, Math.max(1, Math.floor(Number(n)) || 1));
  const texts = which === 'last' ? windows.tail.slice(-count) : windows.head.slice(0, count);
  return texts.some((text) => text.toLowerCase().includes(q));
}

/** The ids of the cached rows ({ sessionId, headTexts, tailTexts }) whose first or last `n` texts hold `query`. */
export function sessionsMatchingMessages(rows: MessageWindowRow[], query: unknown, options: MessageWindowOptions = {}): Array<string | undefined> {
  const q = queryText(query).trim();
  if (q.length < MESSAGE_SEARCH_MIN) return [];
  // Only the window searched is parsed: every row is read on each search.
  const last = options.which === 'last';
  return rows
    .filter((row) =>
      matchesMessageWindow(
        {
          head: last ? [] : parseTexts(row.headTexts),
          tail: last ? parseTexts(row.tailTexts) : [],
        },
        q,
        options,
      ),
    )
    .map((row) => row.sessionId);
}

// Read the windows of this many sessions at a time.
const MESSAGE_WINDOW_BATCH = 500;

// Lower-case characters the trigram index (case_sensitive 0) folds as
// toLowerCase() does: Latin to U+024F, Greek and Cyrillic, but for ƛ and ϳ,
// whose capitals (newer than the index's case table) it does not fold.
// Characters with no case at all match only themselves either way, but for the
// dot 'İ' lowers to. The last test of session-search-messages checks every
// code point against the real index.
function trustedInIndex(char: string): boolean {
  const cp = Number(char.codePointAt(0));
  if (cp === 0x019b || cp === 0x03f3 || cp === 0x0307) return false;
  if (cp < 0x0250 || (cp >= 0x0370 && cp < 0x0500)) return true;
  return char.toUpperCase() === char && char.toLowerCase() === char;
}

/**
 * What to look up in the full-text index before First or Last, or null when
 * the index could miss a session the windows match. 'İ' lowers to 'i' and a
 * combining dot the index does not see, so only a query's last 'i' can fall on
 * one: it is left out of the lookup. Trigrams need 3 characters.
 */
export function indexQueryFor(query: unknown): string | null {
  const q = queryText(query).trim();
  // By code point, as the index folds them: not by grapheme.
  const lower = Array.from(q.toLowerCase());
  if (!lower.every(trustedInIndex)) return null;
  const chars = Array.from(q);
  if (lower[lower.length - 1] === 'i') chars.pop();
  const lookup = chars.join('').trim();
  return Array.from(lookup).length < 3 ? null : lookup;
}

/**
 * search-sessions with First or Last. A text kept in a window is part of its
 * session's indexed messages, so only the sessions the full-text index finds
 * (`db.matchSessionBodyIds`), and those cached without a search document, can
 * match: their windows are the only ones read, a batch at a time. When the
 * index cannot be trusted with the query or refuses it, every row is read.
 * `db` is db.js.
 */
export function searchMessageWindows(query: unknown, options: MessageWindowOptions, db: MessageWindowDb): Array<string | undefined> {
  const q = queryText(query).trim();
  if (q.length < MESSAGE_SEARCH_MIN) return [];
  const lookup = indexQueryFor(q);
  const found = lookup === null ? null : db.matchSessionBodyIds(lookup);
  if (found === null) return sessionsMatchingMessages(db.getMessageWindows(), q, options);
  const ids = [...new Set([...found, ...db.getUnindexedSessionIds()])];
  const matches: Array<string | undefined> = [];
  for (let i = 0; i < ids.length; i += MESSAGE_WINDOW_BATCH) {
    matches.push(...sessionsMatchingMessages(db.getMessageWindows(ids.slice(i, i + MESSAGE_WINDOW_BATCH)), q, options));
  }
  return matches;
}

/**
 * The last text of a conversation, trimmed and cut at `max` characters; '' without one.
 * @public ipc/sessions.ts calls it on the module object that main.ts hands it, which Knip does not follow.
 */
export function lastMessageText(windows: MessageWindows, max = 300): string {
  const last = windows.tail[windows.tail.length - 1] ?? windows.head[windows.head.length - 1] ?? '';
  return cut(last.trim(), max);
}
