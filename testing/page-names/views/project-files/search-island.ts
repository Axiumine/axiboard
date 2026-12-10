// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-files/search-island.ts (legacy project-files-search.js, now search.ts): project-files-view.js
// read openFilesSearch, focusFilesSearch, filesSearchHeadHandlers and renderFilesSearch; every other top-level function
// is published too, and the constants it declared. For the tests that drive a page by them (testing/page-names/README.md).
import * as search from '../../../../src/renderer/views/project-files/search';

/** Every top-level function project-files-search.js declared, under its old global name. */
export const PROJECT_FILES_SEARCH_GLOBALS = [
  'filesSearchState', 'searchOptionsOf', 'rememberSearch', 'openFilesSearch', 'focusFilesSearch', 'filesSearchHeadHandlers',
  'searchToggleHtml', 'renderFilesSearch', 'runFilesSearch', 'searchCounts', 'paintSearchSummary', 'searchMatchHtml',
  'searchActionButton', 'paintSearchResults', 'searchResultKey', 'openSearchMatch', 'dismissSearchMatch', 'dismissSearchFile',
  'replaceSearchMatches', 'replaceAllResults',
] as const;

/** The constants project-files-search.js declared (window values, read by bare name). */
export const PROJECT_FILES_SEARCH_VALUES = ['FILES_SEARCH_DEBOUNCE_MS', 'FILES_SEARCH_PAGE', 'SEARCH_OPTION_KEYS', 'PRESERVE_CASE_ICON', 'SICONS'] as const;

export function installProjectFilesSearch(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  const table = search as unknown as Record<string, unknown>;
  for (const name of [...PROJECT_FILES_SEARCH_GLOBALS, ...PROJECT_FILES_SEARCH_VALUES]) target[name] = table[name];
}
