// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search over the list of projects and sessions, with the buttons of VS Code's: Match case, Match whole word and Use
// regular expression, and Search titles only. One rule for the computer's engine (main/session-find.ts) and for the
// titles and names that each app matches by itself.

import { documentRegExp } from './text-search';
import { textOf } from './text-of';

interface ListSearch {
  matchCase: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  titlesOnly: boolean;
}

/** What of a search the computer's engine is told: the titles are matched where they are shown. */
type TextSearch = Omit<ListSearch, 'titlesOnly'>;

/** The answer of find-sessions: the sessions found, or why there is none (not a regular expression, or it took too long). */
type FoundSessions = { ids: string[] } | { error: string };

/** The text as it is, whatever its case, in the titles and in the messages. */
const PLAIN_SEARCH: Readonly<ListSearch> = { matchCase: false, wholeWord: false, isRegex: false, titlesOnly: false };

/** The buttons in the field, in the order they stand, with what they say. */
const SEARCH_OPTIONS: readonly (readonly [keyof ListSearch, string])[] = [
  ['matchCase', 'Match case'],
  ['wholeWord', 'Match whole word'],
  ['isRegex', 'Use regular expression'],
  ['titlesOnly', 'Search titles only'],
];

/** Whether the full-text index alone cannot answer: one of VS Code's three is on. */
function isPreciseSearch({ matchCase, wholeWord, isRegex }: TextSearch): boolean {
  return matchCase || wholeWord || isRegex;
}

/** The three the engine is told, out of whatever was sent. */
function textSearchOf(value: unknown): TextSearch {
  const sent = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof TextSearch, unknown>>;
  return { matchCase: sent.matchCase === true, wholeWord: sent.wholeWord === true, isRegex: sent.isRegex === true };
}

type TextMatcher = (text: unknown) => boolean;

/**
 * What tells whether a text holds `query`, or what is wrong with it as a regular expression. Nothing matches an empty
 * query. ^ and $ are the ends of a line, as in VS Code.
 */
function textMatcher(query: string, options: TextSearch = PLAIN_SEARCH): { matches: TextMatcher; error: null } | { matches: null; error: string } {
  const wanted = query.trim();
  if (!wanted) return { matches: () => false, error: null };
  try {
    const regex = documentRegExp({ query: wanted, ...textSearchOf(options) });
    const matches: TextMatcher = (text) => {
      regex.lastIndex = 0;
      return regex.test(textOf(text ?? ''));
    };
    return { matches, error: null };
  } catch {
    return { matches: null, error: 'Not a valid regular expression' };
  }
}

/** What tells whether a text holds the query, with the buttons of the field; nothing does when it is no regular expression. */
function matcherOf(query: unknown, options: TextSearch = PLAIN_SEARCH): TextMatcher {
  return textMatcher(typeof query === 'string' ? query : '', options).matches ?? (() => false);
}

export { PLAIN_SEARCH, SEARCH_OPTIONS, isPreciseSearch, textSearchOf, textMatcher, matcherOf };
export type { ListSearch, TextSearch, TextMatcher, FoundSessions };
