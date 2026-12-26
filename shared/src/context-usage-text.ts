// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and the numbers of a session's context (ContextUsage): the bar of
// the desktop and the phone say the same.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ContextUsage } from './remote/dto';

/** How near its end a context is: under 75%, from 75%, from 90%. */
type ContextLevel = 'ok' | 'warn' | 'full';

/** A count of tokens: '950', '1.5k', '142k', '1.2M'. */
function contextTokens(count: number): string {
  if (count < 1000) return String(count);
  if (count < 10_000) return `${Number((count / 1000).toFixed(1))}k`;
  // From here a count of thousands would round to 1000k.
  return count < 999_500 ? `${Math.round(count / 1000)}k` : `${Number((count / 1_000_000).toFixed(1))}M`;
}

/** The share of the window in use, 0 to 100; null when the window is not known: none is guessed. */
function contextShare({ tokens, window }: ContextUsage): number | null {
  return window ? Math.min(100, Math.round((tokens / window) * 100)) : null;
}

function contextLevel(share: number): ContextLevel {
  if (share >= 90) return 'full';
  return share >= 75 ? 'warn' : 'ok';
}

/** '55% ctx', or '142k ctx' while the window is not known, where there is no room for the sentence: a bare number says nothing beside a date and a count of messages. */
function contextShort(usage: ContextUsage): string {
  const share = contextShare(usage);
  return share === null ? `${contextTokens(usage.tokens)} ctx` : `${share}% ctx`;
}

/** 'Context: 142k tokens', or 'Context: 142k of 258k tokens (55%)' when the window is known. */
function contextText(usage: ContextUsage): string {
  const share = contextShare(usage);
  const used = contextTokens(usage.tokens);
  return share === null || !usage.window
    ? `Context: ${used} tokens`
    : `Context: ${used} of ${contextTokens(usage.window)} tokens (${share}%)`;
}

export { contextLevel, contextShare, contextShort, contextText, contextTokens };
export type { ContextLevel };
