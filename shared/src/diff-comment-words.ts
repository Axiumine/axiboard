// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the lines of a comment are called on screen and by a screen reader, and what is said of what was done to it.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import type { DiffComment } from './diff-comments';
import type { ParsedDiff } from './git-diff-model';
import { present } from './present';

type Line = ParsedDiff['hunks'][number]['lines'][number];

function lineName({ kind, oldLine, newLine }: Line): string {
  if (kind === 'remove') return `removed line ${oldLine}`;
  return kind === 'add' ? `added line ${newLine}` : `line ${newLine}`;
}

/** What the button of a line does, with the lines chosen up to it. */
const buttonName = (line: Line, chosen: number): string => (chosen > 1 ? `Comment on ${chosen} lines, to ${lineName(line)}` : `Comment on ${lineName(line)}`);

/** The lines of a comment, by the new version when they are in it. */
function rangeName({ old, new: now }: Pick<DiffComment, 'old' | 'new'>): string {
  const [first, last] = present(now ?? old, 'lines of the comment');
  const range = first === last ? `line ${first}` : `lines ${first}–${last}`;
  return now ? range : `removed ${range}`;
}

/** Once a comment was added, or changed when it had been already; `added`: how many the repository has now. */
const savedNote = (before: Pick<DiffComment, 'old' | 'new' | 'text'>, added: number): string => (before.text ? `Comment on ${rangeName(before)} saved.` : `Comment added, ${added} in all.`);

const removedNote = (left: number): string => `Comment removed, ${left || 'none'} left.`;

/** What to tell after `before`. A region whose words do not change is not read out: the same ones get a space that is not seen. */
const toldAgain = (before: string, text: string): string => (text && text === before ? `${text}\u00a0` : text);

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const countOf = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What is said once comments are in the prompt of a session; `isAdded`: after what was there. */
const inPromptText = (title: string, isAdded: boolean): string => (isAdded ? `Added after what was already in the prompt of “${title}”. Not sent.` : `It is in the prompt of “${title}”, not sent.`);

export { buttonName, rangeName, savedNote, removedNote, toldAgain, capitalized, countOf, inPromptText };
