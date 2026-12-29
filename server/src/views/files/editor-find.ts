// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find and replace in the text of the editor, with the desktop's rules.
import { documentRegExp, documentReplacement, findAllMatches, nextMatchIndex, type DocumentMatch, type SearchOptions } from '@axiboard/shared/text-search';
import { messageOf } from '../../ui/hooks';

export interface Found {
  readonly matches: readonly DocumentMatch[];
  /** Why the query cannot be searched, such as a broken regular expression. */
  readonly error: string | null;
}

export function findInText(text: string, options: SearchOptions): Found {
  if (!options.query) return { matches: [], error: null };
  try {
    return { matches: findAllMatches(text, documentRegExp(options)), error: null };
  } catch (error) {
    return { matches: [], error: messageOf(error).replace(/^Invalid regular expression: /, '') };
  }
}

/** The match after (or before) the selection; -1 when there is none. */
export const stepMatch = (found: Found, selection: DocumentMatch, direction: 1 | -1): number => nextMatchIndex([...found.matches], selection.from, selection.to, direction);

/** "3 of 12", "No results". */
export function findCount(found: Found, at: number): string {
  if (found.error) return found.error;
  if (!found.matches.length) return 'No results';
  return `${at < 0 ? '?' : at + 1} of ${found.matches.length}`;
}

/** The text with one match, or every one, replaced; and how many were. */
export function replaceMatches(text: string, options: SearchOptions, ask: { replace: string; matches: readonly DocumentMatch[] }): string {
  const regex = documentRegExp(options);
  let out = '';
  let end = 0;
  for (const match of ask.matches) {
    out += text.slice(end, match.from) + documentReplacement(regex, options, { text, match }, ask.replace);
    end = match.to;
  }
  return out + text.slice(end);
}
