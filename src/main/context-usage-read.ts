// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many tokens a session's context holds now, from the end of its
// transcript (or its last messages in OpenCode's database). Runs in the
// transcript worker (transcript-ops.ts), asked by context-usage.ts.

import type { ContextUsage } from '../../shared/src/remote/dto';
import { fieldOf, fieldsOf } from '../common/unknown-values';
import { readFromEnd } from './transcript-reader';

/** What one line or message says of the context: its size, none (compacted since), or nothing at all (undefined). */
type Found = { usage: ContextUsage | null } | undefined;

/** What the read asks of a CLI: its transcript file, or the last messages of its database, the newest first. */
interface ContextHarness {
  transcriptPath(row: unknown): string | null;
  readContextMessages?: (sessionId: string | undefined) => { type: string; data: unknown }[];
}

const COMPACTED: Found = { usage: null };

/** How far back a count is looked for: a transcript that counts none is not read whole at every change. */
const SEARCH_BYTES = 4 * 1024 * 1024;

const countOf = (value: unknown): number => (typeof value === 'number' && value > 0 ? value : 0);

/** The tokens of one request as a size; nothing when it counted none (an answer cut before it began). */
function sized(tokens: number, window: unknown = null): Found {
  return tokens > 0 ? { usage: { tokens, window: countOf(window) || null } } : undefined;
}

/**
 * A line of a Claude Code transcript. The count is the statusline's: what was
 * sent for the last answer of the main conversation. The transcript does not
 * say how large the window is.
 */
function claudeLine(entry: unknown): Found {
  const { type, subtype, isCompactSummary, isSidechain, message } = fieldsOf(entry);
  if (isSidechain === true) return undefined; // a subagent's own context
  if (isCompactSummary === true || (type === 'system' && subtype === 'compact_boundary')) return COMPACTED;
  const { usage, model } = fieldsOf(message);
  if (type !== 'assistant' || model === '<synthetic>') return undefined;
  const sent = fieldsOf(usage);
  return sized(countOf(sent.input_tokens) + countOf(sent.cache_creation_input_tokens) + countOf(sent.cache_read_input_tokens));
}

/** A line of a Codex rollout: a token_count event carries what the context holds and, at times, how much it can. */
function codexLine(entry: unknown): Found {
  const { type, payload } = fieldsOf(entry);
  if (type === 'compacted') return COMPACTED;
  if (type !== 'event_msg' || fieldOf(payload, 'type') !== 'token_count') return undefined;
  const info = fieldsOf(fieldOf(payload, 'info')); // null on the first one of a rollout
  const last = fieldsOf(info.last_token_usage);
  const tokens = countOf(last.total_tokens) || countOf(last.input_tokens) + countOf(last.output_tokens);
  return sized(tokens, info.model_context_window);
}

/** A message of OpenCode's database; its input tokens leave the cached ones out. */
function openCodeMessage({ type, data }: { type: string; data: unknown }): Found {
  if (type === 'compaction') return COMPACTED;
  const tokens = fieldsOf(fieldOf(data, 'tokens')); // none on an answer only begun
  const cache = fieldsOf(tokens.cache);
  return sized(countOf(tokens.input) + countOf(cache.read) + countOf(cache.write));
}

const LINE_READERS = new Map<string, (entry: unknown) => Found>([
  ['claude', claudeLine],
  ['codex', codexLine],
]);

/** The first answer among the entries, looked at from the newest one. */
function firstFound<T>(newestFirst: T[], read: (entry: T) => Found): Found {
  for (const entry of newestFirst) {
    const found = read(entry);
    if (found) return found;
  }
  return undefined;
}

/** The context of a cached session, or null when its transcript does not say (yet). */
async function readContextUsage(harness: ContextHarness, row: { runtime?: string; sessionId?: string }): Promise<ContextUsage | null> {
  if (harness.readContextMessages) {
    return firstFound(harness.readContextMessages(row.sessionId), openCodeMessage)?.usage ?? null;
  }
  const read = LINE_READERS.get(row.runtime ?? 'claude');
  const file = harness.transcriptPath(row);
  if (!read || !file) return null;
  const last = (entries: unknown[]) => firstFound(entries.toReversed(), read);
  const near = (entries: unknown[], bytes: number) => last(entries) ?? (bytes < SEARCH_BYTES ? undefined : { usage: null });
  const found = await readFromEnd<Found>(file, near, last, false);
  return found?.usage ?? null;
}

export { readContextUsage };
export type { ContextHarness };
