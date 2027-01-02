// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search over the list of projects and sessions, with the buttons in its field (shared/src/list-search.ts): what
// they say, what the search finds, and why it finds nothing when the text is no regular expression.
import { PLAIN_SEARCH, isPreciseSearch, textMatcher, textSearchOf, type ListSearch, type TextMatcher, type TextSearch } from '../../../../shared/src/list-search';
import { ObservableValue } from '../../state/observable';
import { shortProjectPath } from '../../ui/utils';
import { queryAllInPage, queryInPage } from '../../views/sidebar/page-lookups';
import { searchMatchesWithTitles } from '../../views/sidebar/search-results';
import { app, el } from './state';

/** Match case, whole word and regular expression: on while the window is open. "Search titles only" is a setting, kept in state.ts. */
export const textSearch = new ObservableValue<TextSearch>(textSearchOf(PLAIN_SEARCH));

export interface ShownSearch {
  query: string;
  options: ListSearch;
}

const NO_SEARCH: ShownSearch = { query: '', options: PLAIN_SEARCH };

/** The search whose results the lists show: not the text being written, nor one that could not be run. */
let shown = NO_SEARCH;
export const shownSearch = (): ShownSearch => shown;

/** Counts the searches: the answer of one that another has followed is dropped. */
let lastRun = 0;

/** Says under the field why the text was not searched, or takes that away. */
function showSearchError(error: string | null): void {
  const line = queryInPage('#search-error');
  if (line) {
    line.textContent = error ?? '';
    line.hidden = error === null;
  }
  queryInPage('#search-box')?.classList.toggle('is-wrong', error !== null);
  el('searchInput').setAttribute('aria-invalid', String(error !== null));
}

/** No search any more: one that still runs is not waited for. */
export function forgetSearch(): void {
  lastRun++;
  shown = NO_SEARCH;
  showSearchError(null);
}

/** The folders whose name matches; null when none does. */
function foldersNamed(matches: TextMatcher): Set<string> | null {
  const named = app.cachedAllProjects.filter(({ projectPath }) => matches(shortProjectPath(projectPath)));
  return named.length ? new Set(named.map(({ projectPath }) => projectPath)) : null;
}

/** The sessions the computer finds, or what kept it from searching. Titles alone are matched here, where they are shown. */
async function idsOf(query: string, options: ListSearch): Promise<{ ids: string[] } | { error: string }> {
  if (!isPreciseSearch(options)) return { ids: (await window.api.search('session', query, options.titlesOnly)).map(({ id }) => id) };
  return options.titlesOnly ? { ids: [] } : window.api.findSessions(query, textSearchOf(options));
}

export interface FoundInLists {
  matchIds: Set<string>;
  projectPaths: Set<string> | null;
}

/** What `query` finds with the buttons as they are; null when the lists stay as they were: it cannot be searched, or another search followed it. */
export async function findInLists(query: string): Promise<FoundInLists | null> {
  const run = ++lastRun;
  const options: ListSearch = { ...textSearch.get(), titlesOnly: app.searchTitlesOnly };
  const { matches, error } = textMatcher(query, options);
  showSearchError(error);
  if (!matches) return null;
  let found: Awaited<ReturnType<typeof idsOf>>;
  try {
    found = await idsOf(query, options);
  } catch (failure) {
    if (run !== lastRun) return null;
    throw failure;
  }
  if (run !== lastRun) return null;
  if ('error' in found) {
    showSearchError(found.error);
    return null;
  }
  shown = { query, options };
  // The index has no terminals and no session without a transcript yet, so those are found by the title their row shows.
  return { matchIds: searchMatchesWithTitles(found.ids, app.cachedAllProjects, query, options), projectPaths: options.titlesOnly ? foldersNamed(matches) : null };
}

const isOption = (name: string | undefined): name is keyof TextSearch => name === 'matchCase' || name === 'wholeWord' || name === 'isRegex';

function paintOptions(buttons: readonly HTMLElement[]): void {
  const options = textSearch.get();
  for (const button of buttons) {
    const { searchOption } = button.dataset;
    const isOn = isOption(searchOption) && options[searchOption];
    button.classList.toggle('active', isOn);
    button.setAttribute('aria-pressed', String(isOn));
  }
}

/** The three buttons: each turns its option on and off, and the search on show runs again. */
export function wireSearchOptions(searchAgain: () => void): void {
  const buttons = [...queryAllInPage<HTMLElement>('#search-box [data-search-option]')];
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const { searchOption } = button.dataset;
      if (!isOption(searchOption)) return;
      textSearch.set({ ...textSearch.get(), [searchOption]: !textSearch.get()[searchOption] });
      paintOptions(buttons);
      searchAgain();
    });
  }
  paintOptions(buttons);
}
