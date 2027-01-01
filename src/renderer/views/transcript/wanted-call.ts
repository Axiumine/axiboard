// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The call a conversation is opened at, from the Activity tab, among the calls of its entries (shared/src/wanted-call.ts
// says which one).
import { calledAt } from '../../../../shared/src/wanted-call';
import type { WantedCall } from '../../../../shared/src/wanted-call';
import type { JsonlBlock, JsonlEntry } from './entries';

export type { WantedCall };

function callsOf(entry: JsonlEntry): WantedCall[] {
  const blocks: unknown = entry.message?.content || entry.content;
  if (!Array.isArray(blocks)) return [];
  return (blocks as JsonlBlock[]).flatMap(({ type, id }) => (type === 'tool_use' && id ? [{ id, at: entry.timestamp ?? '' }] : []));
}

/** The id of the call to mark; none when nothing was called before that time. */
export function findCall(entries: readonly JsonlEntry[], wanted: WantedCall): string | undefined {
  return calledAt(entries.flatMap(callsOf), wanted);
}
