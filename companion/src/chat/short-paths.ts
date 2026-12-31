// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tool's row names a file of the session's folder from that folder on: the whole path shows in the opened row.
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { isWindowsPath } from '@/files/computer-path';

/** A tool call whose row says less than the path it worked on. */
export type ShortenedTool = Extract<ChatItem, { kind: 'tool' }> & { wholePath?: string };

/** `path` from `folder` on, with / as inside a folder; null when it is not inside it. */
function insideOf(path: string, folder: string): string | null {
  const windows = isWindowsPath(folder);
  const plain = (text: string) => (windows ? text.replace(/\\/g, '/') : text);
  const root = `${plain(folder).replace(/\/+$/, '')}/`;
  const full = plain(path);
  return full.startsWith(root) && full.length > root.length ? full.slice(root.length) : null;
}

// The same item gives the same shortened one: a row is drawn again only when its item changes.
const made = new WeakMap<ChatItem, { folder: string; item: ChatItem }>();

function shortened(item: ChatItem, folder: string): ChatItem {
  if (item.kind !== 'tool') return item;
  const input = (item.input ?? {}) as Record<string, unknown>;
  if (input.command !== undefined || (item.summary !== input.file_path && item.summary !== input.path)) return item;
  const short = insideOf(item.summary, folder);
  if (short === null) return item;
  const out: ShortenedTool = { ...item, summary: short, wholePath: item.summary };
  return out;
}

/** The items with the summary of a call on a file inside `folder` made relative to it; a command stays as it is. */
export function withShortPaths(items: ChatItem[], folder: string | undefined): ChatItem[] {
  if (!folder) return items;
  return items.map((item) => {
    const hit = made.get(item);
    if (hit?.folder === folder) return hit.item;
    const out = shortened(item, folder);
    made.set(item, { folder, item: out });
    return out;
  });
}
