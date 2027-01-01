// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a find in a terminal finds, and says, by the rules of the desktop's find bar (renderer/ui/find): the same
// options, the first match at the top of the history, a count that stops at 1000.
import { buildSearchRegExp, matchesInLine, type SearchOptions } from '@axiboard/shared/text-search';
import { messageOf } from '../../ui/hooks';
import { placeOf, type Line, type Span } from './scrollback';

/** Past these the desktop's terminal stops counting too. */
export const MOST_MATCHES = 1000;

export interface Match extends Span {
  readonly line: Line;
  /** The row it starts on. */
  readonly row: number;
}

export interface Found {
  readonly matches: readonly Match[];
  /** There are more than it counts. */
  readonly more: boolean;
  /** Why the query cannot be searched, as a broken regular expression. */
  readonly error: string | null;
}

export const NOTHING: Found = { matches: [], more: false, error: null };

export function findIn(lines: readonly Line[], options: SearchOptions): Found {
  if (!options.query) return NOTHING;
  let regex: RegExp;
  try {
    regex = buildSearchRegExp(options);
  } catch (error) {
    return { ...NOTHING, error: messageOf(error) };
  }
  const matches: Match[] = [];
  for (const line of lines) {
    const left = MOST_MATCHES + 1 - matches.length;
    for (const { column, length } of matchesInLine(regex, line.text, left)) matches.push({ line, start: column, end: column + length, row: placeOf(line, column).row });
    if (matches.length > MOST_MATCHES) break;
  }
  return { matches: matches.slice(0, MOST_MATCHES), more: matches.length > MOST_MATCHES, error: null };
}

export interface Spot {
  readonly row: number;
  readonly start: number;
}

export const isAt = (match: Match | undefined, spot: Spot): boolean => match?.row === spot.row && match.start === spot.start;

/** The match at a spot or the first after it, the first of all when none is after; -1 with no match. */
export function nearest(matches: readonly Match[], spot: Spot | null): number {
  if (!matches.length) return -1;
  if (!spot) return 0;
  const after = matches.findIndex((match) => match.row > spot.row || (match.row === spot.row && match.start >= spot.start));
  return Math.max(0, after);
}

/** The match next to the one at a spot, round the ends. */
export function stepped(matches: readonly Match[], spot: Spot | null, direction: 1 | -1): number {
  const near = nearest(matches, spot);
  if (near < 0 || !spot) return near;
  // With the marked one gone, the nearest is already the next one down.
  const there = isAt(matches[near], spot) || direction < 0 ? direction : 0;
  return (near + there + matches.length) % matches.length;
}

/** "3 of 12", "No results", "Invalid", as the desktop's bar says them; nothing with nothing typed. */
export function countText(query: string, { matches, more, error }: Found, at: number): string {
  if (!query) return '';
  if (error !== null) return 'Invalid';
  if (!matches.length) return 'No results';
  return `${at + 1} of ${matches.length}${more ? '+' : ''}`;
}
