// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Search view (search.tsx) reads of a root's search: its options, its counts, a
// match's line and the summary line.
import type { SearchFileAnswer, SearchFilesAnswer, SearchMatchAnswer } from '../../../common/ipc/types';
import * as TextSearch from '../../../../shared/src/text-search';
import { mountIsland } from '../../app/mount';
import type { SearchState } from './files-ui-types';
import { noResultsText } from './search-notice';
import { SummaryText } from './SearchParts';
import type { MatchLine } from './SearchParts';

export const FILES_SEARCH_DEBOUNCE_MS = 300;
export const FILES_SEARCH_PAGE = 2500; // match rows drawn at once; "Show more" draws the next ones

/** One match, as the search worker returns it. */
export type SearchMatch = SearchMatchAnswer;
export type SearchFile = SearchFileAnswer;
/** The reply of window.api.searchProjectFiles (kept as the state's results when ok). */
export type SearchResults = SearchFilesAnswer;
export type { SearchState };
export interface SearchOptions {
  query: string;
  isRegex: boolean;
  matchCase: boolean;
  wholeWord: boolean;
  preserveCase: boolean;
  include: string;
  exclude: string;
  includeIgnored: boolean;
}
export type Container = HTMLElement | null | undefined;
export type OptionFlag = 'matchCase' | 'wholeWord' | 'isRegex' | 'preserveCase' | 'includeIgnored';

export function searchOptionsOf(s: Pick<SearchState, keyof SearchOptions>): SearchOptions {
  // A state carried over from before Preserve Case has no such option.
  const carried: Partial<SearchState> = s;
  return { query: s.query, isRegex: s.isRegex, matchCase: s.matchCase, wholeWord: s.wholeWord, preserveCase: !!carried.preserveCase, include: s.include, exclude: s.exclude, includeIgnored: s.includeIgnored };
}

export function searchCounts(results: SearchResults | null | undefined): { files: number; matches: number } {
  const files = results?.files || [];
  return { files: files.length, matches: files.reduce((n, f) => n + f.matches.length, 0) };
}

function countText(matches: number, files: number): string {
  const results = matches === 1 ? '' : 's';
  const inFiles = files === 1 ? '' : 's';
  return `${matches} result${results} in ${files} file${inFiles}`;
}

/** The summary of a search that ran. */
function foundText({ includeIgnored, notice }: SearchState, results: SearchResults): string {
  const { files, matches } = searchCounts(results);
  let text = matches ? countText(matches, files) : noResultsText(includeIgnored);
  if (results.limitHit) text += results.timedOut ? ' — the search stopped early, narrow it to see the rest' : ' — more results than shown, narrow the search';
  return notice ? `${notice} ${text}` : text;
}

/** What the summary line says. */
function summaryText(s: SearchState): string {
  if (s.running) return 'Searching…';
  if (s.error) return s.error;
  return s.results ? foundText(s, s.results) : s.notice || '';
}

export function paintSearchSummary(s: SearchState, container: Container): void {
  const el = container?.querySelector<HTMLElement>('.ws-search-summary');
  if (!el) return;
  el.classList.toggle('is-error', !!s.error);
  mountIsland(el, <SummaryText text={summaryText(s)} />, { sync: true });
}

/** The match line as the results show it: a little before, the match, the rest (and the replacement when Replace is showing). */
export function searchMatchLine(s: SearchState, match: SearchMatch): MatchLine {
  let before = match.before.replace(/^\s+/, '');
  if (match.before.length >= 60 && before === match.before) before = '…' + before;
  let replacement: string | null = null;
  if (s.showReplace) {
    replacement = s.replace;
    try {
      replacement = TextSearch.replacementFor(searchOptionsOf(s), match.text, s.replace, { line: match.before + match.text + match.after, column: match.before.length });
    } catch {
      /* the replacement shown is the text as typed */
    }
  }
  return { before, text: match.text, after: match.after, replacement };
}
