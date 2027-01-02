// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the lines of a comment are called on screen and by a screen reader, and what is said of what was done to it.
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

/** Once a comment was added, or changed when it had been already; `added`: how many the repository has now. */
export const savedNote = (before: Pick<DiffComment, 'old' | 'new' | 'text'>, added: number): string => (before.text ? `Comment on ${rangeName(before)} saved.` : `Comment added, ${added} in all.`);

export const removedNote = (left: number): string => `Comment removed, ${left || 'none'} left.`;

/** What to tell after `before`. A region whose words do not change is not read out: the same ones get a space that is not seen. */
export const toldAgain = (before: string, text: string): string => (text && text === before ? `${text}\u00a0` : text);

export const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const countOf = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
