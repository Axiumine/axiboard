// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search and replace across a folder in the Files tab. The model is in shared/,
// which Axiboard Server uses too.
export { countMatches, dismissFile, dismissMatch, EMPTY_SEARCH, matchKey, matchParts, MAX_RESULTS, NO_DISMISSED, queryOptions, replaceOpts, replaceReport, replacementText, replaceTargets, resultRows, searchOpts, splitPath, summaryText, visibleFiles } from '@axiboard/shared/file-search';
export type { Dismissed, ReplaceResult, ReplaceTarget, ResultRow, SearchFile, SearchForm, SearchMatch, SearchResult } from '@axiboard/shared/file-search';
