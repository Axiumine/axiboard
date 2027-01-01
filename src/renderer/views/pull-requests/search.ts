// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's search box, its People filter and its Prompt menu, as typed functions. The search itself is
// shared with Axiboard Server (shared/src/pulls-search-model.ts); here is what makes HTML of it. The component that
// renders the marked text is in search-marked.tsx.

import { textIfAny } from '../../../common/unknown-values';
import { prSearchRanges, type MaybeSearch } from '../../../../shared/src/pulls-search-model';

export { PR_PROMPTS, prByPeople, prFileHit, prGlobMatches, prMarkPieces, prParseSearch, prPeopleChoices, prPeopleLabel, prPromptText, prRepoRef, prSearchMatch, prSearchRanges, prSearchWhereText, prTextsStale, prTogglePerson } from '../../../../shared/src/pulls-search-model';
/** @public The golden test and test/pull-request-search.test.js reach it, through a require() Knip does not follow. */
export { prGlobRegExp } from '../../../../shared/src/pulls-search-model';
export type { MaybeSearch, PersonChoice, PromptKind, PromptRepo, PrTexts, Search, SearchWhere, WhereLike } from '../../../../shared/src/pulls-search-model';

export function prSearchEscape(text: unknown): string {
  return textIfAny(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** `text` as HTML with the search's words marked; `whole` marks all of it (a file a pattern found). */
export function prMarkHtml(text: unknown, search: MaybeSearch, { whole = false }: { whole?: boolean } = {}): string {
  const value = textIfAny(text);
  if (whole && value) return `<mark class="pr-hit">${prSearchEscape(value)}</mark>`;
  const ranges = prSearchRanges(value, search);
  if (!ranges.length) return prSearchEscape(value);
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    out += prSearchEscape(value.slice(at, start)) + `<mark class="pr-hit">${prSearchEscape(value.slice(start, end))}</mark>`;
    at = end;
  }
  return out + prSearchEscape(value.slice(at));
}
