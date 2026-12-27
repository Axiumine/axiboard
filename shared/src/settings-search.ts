// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings search, of the desktop's Settings page and the phone's: which settings answer a query, in
// what order, and the words to mark (part of settings-model.ts). No DOM, no Node.
import type { SearchableSetting, SearchFound } from './settings-types';
import { textOf } from './text-of';

/** The lists a search gives, in the order they show, with their headings. */
const SEARCH_GROUPS: readonly { key: 'titles' | 'descriptions'; label: string }[] = [
  { key: 'titles', label: 'Found in titles' },
  { key: 'descriptions', label: 'Found in descriptions' },
];

/** The words of a query, in lower case. */
const searchWords = (query: unknown): string[] =>
  textOf(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

/**
 * The entries ({ title, description }) that answer `query`, each list in the
 * order given: `titles` have every word in their title; `descriptions` are
 * the others that have every word in their title or description.
 */
function searchSettings<T extends SearchableSetting>(entries: readonly T[], query: string): SearchFound<T> {
  const words = searchWords(query);
  const titles: T[] = [];
  const descriptions: T[] = [];
  if (!words.length) return { titles, descriptions };
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    if (words.every((w) => title.includes(w))) {
      titles.push(entry);
      continue;
    }
    const description = entry.description.toLowerCase();
    if (words.every((w) => title.includes(w) || description.includes(w))) descriptions.push(entry);
  }
  return { titles, descriptions };
}

/**
 * `text` in pieces, in order, `match` true on the ones that are a word of
 * `query`. Words that overlap give matching pieces one after the other.
 */
function searchParts(text: string, query: string): { text: string; match: boolean }[] {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const word of searchWords(query)) {
    for (let i = lower.indexOf(word); i >= 0; i = lower.indexOf(word, i + word.length)) ranges.push([i, i + word.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts: { text: string; match: boolean }[] = [];
  let done = 0;
  const add = (from: number, to: number, match: boolean) => {
    if (to > from) parts.push({ text: text.slice(from, to), match });
  };
  for (const [from, to] of ranges) {
    if (to <= done) continue;
    const start = Math.max(from, done);
    add(done, start, false);
    add(start, to, true);
    done = to;
  }
  add(done, text.length, false);
  return parts;
}

/** Where a result is: "Tab › Section", the section left out when it is named as its tab. */
function searchWhere(tab: string, section: string): string {
  const same = section.toLowerCase() === tab.toLowerCase();
  return [tab, same ? '' : section].filter(Boolean).join(' › ');
}

/** The line above the results; '' without a query. */
function searchStatus(query: string, count: number): string {
  const text = textOf(query || '').trim();
  if (!text) return '';
  if (!count) return `No setting matches “${text}”.`;
  return count === 1 ? '1 setting found' : `${count} settings found`;
}

export { SEARCH_GROUPS, searchSettings, searchParts, searchWhere, searchStatus };
