// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fieldsOf, isList } from '../common/unknown-values';

export const DEFAULT_MAX_LENGTH = 4000;

/** A block of a message's content that holds words. */
function isTextBlock(block: unknown): block is { text: string } {
  const { type, text } = fieldsOf(block);
  return type === 'text' && typeof text === 'string';
}

/** The words of a message's content: itself, or its text blocks a blank line apart. */
function wordsOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!isList(content)) return '';
  return content
    .filter(isTextBlock)
    .map((block) => block.text)
    .join('\n\n');
}

/** What the assistant says in an entry; '' for another's, and for one with no words. */
function saidIn(entry: unknown): string {
  const { type, message } = fieldsOf(entry);
  const { role, content } = fieldsOf(message);
  if (type !== 'assistant' && role !== 'assistant') return '';
  return wordsOf(content).replace(/\r\n?/g, '\n').trim();
}

/**
 * Return the text from the final assistant message in a normalized transcript,
 * as { text, truncated }. Tool calls and thinking blocks are deliberately
 * ignored: the overview hover is a preview of what the assistant ultimately
 * said to the user. `truncated` lets the hover say so instead of ending
 * mid-sentence with no sign that there is more.
 */
export function lastAssistantMessage(entries: unknown, maxLength: number = DEFAULT_MAX_LENGTH): { text: string; truncated: boolean } {
  if (!isList(entries)) return { text: '', truncated: false };

  for (let i = entries.length - 1; i >= 0; i--) {
    const text = saidIn(entries[i]);
    if (!text) continue;
    if (!Number.isFinite(maxLength) || maxLength < 1 || text.length <= maxLength) return { text, truncated: false };
    return { text: text.slice(0, maxLength).trimEnd(), truncated: true };
  }

  return { text: '', truncated: false };
}
