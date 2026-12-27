// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of the folded blocks of the Chat, for Find (chat-find.ts): a folded
// block is not in the page, so its text comes from the data.
import type { ChatRow } from '../../../../shared/src/chat/chat-groups';
import { planOf } from '../../../../shared/src/chat/file-refs';
import { genUiOf } from '../../../../shared/src/chat/genui';
import { questionsOf } from '../../../../shared/src/chat/questions';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { toolDetailsText, toolName } from './ToolRows';

const quote = (id: string) => id.replace(/["\\]/g, '\\$&');
const headOf = (id: string) => `[data-find-head="${quote(id)}"]`;
const contentOf = (id: string) => `[data-find-content="${quote(id)}"]`;

/**
 * Text a folded block holds: `open` the blocks to open to show it (the
 * outermost first), `target` the element that shows it then.
 */
export interface FoldSegment {
  text: string;
  open: string[];
  target: string;
}

type Folds = Map<string, FoldSegment[]>;

/** A tool call or the thinking inside a group: its head, then what it opens to. */
function innerSegments(item: ChatItem, outer: string[]): FoldSegment[] {
  if (item.kind === 'tool') {
    return [
      { text: toolName(item.name) + item.summary, open: outer, target: headOf(item.id) },
      { text: toolDetailsText(item), open: [...outer, item.id], target: contentOf(item.id) },
    ];
  }
  if (item.kind === 'thinking') {
    return [
      { text: 'Thinking', open: outer, target: headOf(item.id) },
      { text: item.text, open: [...outer, item.id], target: contentOf(item.id) },
    ];
  }
  return [];
}

/** A group of tool calls, and each block inside it. */
function addGroup(folds: Folds, id: string, items: readonly ChatItem[]): void {
  folds.set(
    id,
    items.flatMap((item) => innerSegments(item, [id])),
  );
  for (const item of items) {
    const content = innerSegments(item, []).slice(1);
    if (content.length) folds.set(item.id, content);
  }
}

/** What a block of its own hides when folded. */
function foldedText(item: ChatItem, questionCards: boolean): string | undefined {
  if (item.kind === 'tool') {
    // Cards with nothing folded: their text is in the page.
    if (genUiOf(item) || (questionCards && questionsOf(item))) return undefined;
    const plan = planOf(item);
    return plan ? plan.text : toolDetailsText(item);
  }
  if (item.kind === 'thinking') return item.text;
  if (item.kind === 'notice') return item.detail;
  return undefined;
}

/** The text of every block that can be folded, by the block's id. */
export function foldSegments(rows: ChatRow[], questionCards = false): Folds {
  const folds: Folds = new Map();
  for (const row of rows) {
    if (row.kind === 'tools') {
      addGroup(folds, row.id, row.items);
    } else if (row.kind === 'item') {
      const { id } = row.item;
      const text = foldedText(row.item, questionCards);
      if (text) folds.set(id, [{ text, open: [id], target: contentOf(id) }]);
    }
  }
  return folds;
}
