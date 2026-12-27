// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The call a conversation is opened at, from the Activity tab. Codex runs several commands in one call and gives each an id of its
// own, which the messages do not have: then it is the call that was running at that time, the last one made before it.
import type { JsonlBlock, JsonlEntry } from './entries';

export interface WantedCall {
  id: string;
  /** ISO time of the action. */
  at: string;
}

interface Call {
  id: string;
  at: string;
}

function callsOf(entry: JsonlEntry): Call[] {
  const blocks: unknown = entry.message?.content || entry.content;
  if (!Array.isArray(blocks)) return [];
  return (blocks as JsonlBlock[]).flatMap(({ type, id }) => (type === 'tool_use' && id ? [{ id, at: entry.timestamp ?? '' }] : []));
}

/** The id of the call to mark; none when nothing was called before that time. */
export function findCall(entries: readonly JsonlEntry[], { id, at }: WantedCall): string | undefined {
  const calls = entries.flatMap(callsOf);
  if (calls.some((call) => call.id === id)) return id;
  const time = Date.parse(at);
  return calls.findLast((call) => Date.parse(call.at) <= time)?.id;
}
