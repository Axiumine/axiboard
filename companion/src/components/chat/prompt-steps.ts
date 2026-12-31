// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { isPrompt } from '@axiboard/shared/chat/prompts';
import type { ChatRow } from '@axiboard/shared/chat/chat-groups';

/**
 * Where Previous (-1) or Next (1) prompt goes, as an index in `rows` (newest first). It steps from `at`, the prompt it went to
 * last while that one is still on screen, else from the rows on screen: before the oldest of them, or after the newest. Null
 * when there is none that way.
 */
export function promptStep(rows: readonly ChatRow[], shown: ReadonlySet<string>, at: string | null, direction: -1 | 1): number | null {
  const onScreen = rows.flatMap((row, index) => (shown.has(row.id) ? [index] : []));
  const last = at !== null && shown.has(at) ? rows.findIndex((row) => row.id === at) : -1;
  const from = last >= 0 ? last : direction < 0 ? (onScreen.at(-1) ?? 0) : (onScreen[0] ?? 0);
  // Newest first: an earlier request is further along.
  for (let index = from - direction; index >= 0 && index < rows.length; index -= direction) {
    const row = rows[index];
    if (row?.kind === 'item' && isPrompt(row.item)) return index;
  }
  return null;
}
