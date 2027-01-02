// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the list of comments: by file, then by line, each with its box that says whether it goes, its lines, its
// marks and its words.
import { unfinished, type Listed } from '@axiboard/shared/diff-comment-list';
import { capitalized, rangeName } from '@axiboard/shared/diff-comment-words';
import type { ListRow } from '../../ui/list';
import { nameText, plainText } from '../../ui/plain-text';

export type CommentEntry = { readonly kind: 'file'; readonly key: string; readonly path: string } | { readonly kind: 'comment'; readonly key: string; readonly one: Listed };

/** `listed` is in order of file already. */
export function entriesOf(listed: readonly Listed[]): CommentEntry[] {
  return listed.flatMap((one, at): CommentEntry[] => {
    const { path, id } = one.comment;
    const row: CommentEntry = { kind: 'comment', key: id, one };
    return listed[at - 1]?.comment.path === path ? [row] : [{ kind: 'file', key: `file:${path}`, path }, row];
  });
}

/** Which diff it is on, and whether it is written. */
const kindOf = ({ where, text, draft }: Listed['comment']): string[] => [where === 'branch' ? 'Branch' : '', unfinished(text, draft)];

const inPrompt = ({ put }: Listed['comment']): string => (put ? `In the prompt of “${plainText(put.title)}”` : '');

/** What is said of a comment beside its lines; '' for one with nothing to say. */
export function marksOf({ comment, at }: Listed): string {
  return [...kindOf(comment), at === null ? 'Outdated' : '', inPrompt(comment)].filter(Boolean).join(' · ');
}

export const titleOf = ({ comment, at }: Listed): string => capitalized(rangeName(at ?? comment));

export function entryRow(entry: CommentEntry, chosen: ReadonlySet<string>): ListRow {
  if (entry.kind === 'file') return { title: nameText(entry.path), tone: 'accent' };
  const { one } = entry;
  const { comment } = one;
  const box = chosen.has(comment.id) && comment.text ? '[x]' : '[ ]';
  const words = plainText(comment.text || (comment.draft ?? '')).replaceAll('\n', ' ');
  const detail = [...kindOf(comment), inPrompt(comment)].filter(Boolean).join(' · ');
  // Never cut: the words and the session's name give way to it.
  const outdated = one.at === null ? { tone: 'warning' as const, state: 'Outdated' } : {};
  return { title: `${box} ${titleOf(one)}: ${words}`, detail, titleFirst: true, indent: 1, ...outdated };
}
