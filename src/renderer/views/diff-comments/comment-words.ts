// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the lines of a comment are called on screen and by a screen reader.
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import type { DiffComment } from '../../../common/diff-comments';
import { present } from '../../../common/present';

type Line = ParsedDiff['hunks'][number]['lines'][number];

function lineName({ kind, oldLine, newLine }: Line): string {
  if (kind === 'remove') return `removed line ${oldLine}`;
  return kind === 'add' ? `added line ${newLine}` : `line ${newLine}`;
}

/** What the button of a line does, with the lines chosen up to it. */
export const buttonName = (line: Line, chosen: number): string => (chosen > 1 ? `Comment on ${chosen} lines, to ${lineName(line)}` : `Comment on ${lineName(line)}`);

/** The lines of a comment, by the new version when they are in it. */
export function rangeName({ old, new: now }: Pick<DiffComment, 'old' | 'new'>): string {
  const [first, last] = present(now ?? old, 'lines of the comment');
  const range = first === last ? `line ${first}` : `lines ${first}–${last}`;
  return now ? range : `removed ${range}`;
}

export const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const countOf = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
