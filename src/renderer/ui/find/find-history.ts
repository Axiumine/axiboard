// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was searched, kept in localStorage by kind ('find', 'replace'): the
// editor's find bar and the find bars of the terminal, the chat and the
// message viewer share the 'find' list, as VS Code's find widgets do.
import { isList } from '../../../common/unknown-values';
const HISTORY_LIMIT = 50;

const historyCache: Record<string, string[]> = {};

function readHistory(kind: string): string[] {
  if (!historyCache[kind]) {
    let list: unknown = [];
    try {
      list = JSON.parse(localStorage.getItem(`editorFindHistory:${kind}`) || '[]');
    } catch {
      // No storage, or what it holds is no list of JSON: the history starts empty.
    }
    historyCache[kind] = isList(list) ? list.filter((v: unknown): v is string => typeof v === 'string') : [];
  }
  return historyCache[kind];
}

/** `value` as the latest entry of the `kind` history (once, at the end), at most HISTORY_LIMIT. */
function pushHistory(kind: string, value: string) {
  if (!value) return;
  const list = readHistory(kind).filter((v) => v !== value);
  list.push(value);
  historyCache[kind] = list.slice(-HISTORY_LIMIT);
  try {
    localStorage.setItem(`editorFindHistory:${kind}`, JSON.stringify(historyCache[kind]));
  } catch {
    // No storage, or a full one: the history is kept for this page only.
  }
}

export { HISTORY_LIMIT, readHistory, pushHistory };
