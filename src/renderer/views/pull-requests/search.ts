// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's search box, its People filter and its Prompt menu: the rules are the shared module's, which
// the phone app has too, and the marked text as HTML is here. The component that renders it is in search-marked.tsx.
import { textIfAny } from '../../../common/unknown-values';
import { prSearchRanges, type MaybeSearch } from '../../../../shared/src/pulls-search';

export * from '../../../../shared/src/pulls-search';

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
