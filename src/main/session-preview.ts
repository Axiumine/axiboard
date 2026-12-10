// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
export const DEFAULT_MAX_LENGTH = 4000;

/** A block of a message's content, as far as the preview reads it. */
interface ContentBlock {
  type?: string;
  text?: unknown;
}

/** A normalized transcript entry, as far as the preview reads it. */
interface PreviewEntry {
  type?: string;
  message?: { role?: string; content?: string | ContentBlock[] | null } | null;
}

/**
 * Return the text from the final assistant message in a normalized transcript,
 * as { text, truncated }. Tool calls and thinking blocks are deliberately
 * ignored: the overview hover is a preview of what the assistant ultimately
 * said to the user. `truncated` lets the hover say so instead of ending
 * mid-sentence with no sign that there is more.
 */
export function lastAssistantMessage(entries: unknown, maxLength: number = DEFAULT_MAX_LENGTH): { text: string; truncated: boolean } {
  if (!Array.isArray(entries)) return { text: '', truncated: false };

  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as PreviewEntry | null | undefined;
    if (!entry || (entry.type !== 'assistant' && entry.message?.role !== 'assistant')) continue;

    const content = entry.message?.content;
    let text = '';
    if (typeof content === 'string') {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .filter((block): block is ContentBlock & { text: string } => !!block && block.type === 'text' && typeof block.text === 'string')
        .map(block => block.text)
        .join('\n\n');
    }

    text = text.replace(/\r\n?/g, '\n').trim();
    if (!text) continue;
    if (!Number.isFinite(maxLength) || maxLength < 1 || text.length <= maxLength) return { text, truncated: false };
    return { text: text.slice(0, maxLength).trimEnd(), truncated: true };
  }

  return { text: '', truncated: false };
}
