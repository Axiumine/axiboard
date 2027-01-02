// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where one is in a diff that takes comments: the row under the cursor, the lines picked and the comment being written.
import { anchorAt } from '@axiboard/shared/diff-comment-anchor';
import { newComment, placedOn, shownAt, type CommentedDiff } from '@axiboard/shared/diff-comment-list';
import type { KeptComment } from '@axiboard/shared/diff-comment-store';
import { randomUUID } from 'node:crypto';
import { useEffect, useState } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { nameText } from '../../ui/plain-text';
import { addComment, cancelComment, editComment, removeComment, type Commenting } from './comment-acts';
import { useFollowing } from './comment-follow';
import { cardKey, lineKey, rowsOf, spanAt, type CommentRow, type Range } from './comment-model';
import { useComments, type Comments } from './comments-data';

/** Lines to open the field on, with what they were where they were picked in another diff; or a comment to stand on, by its id. */
export type OpenAt = { readonly first: number; readonly last: number; readonly code?: string } | string;

/** The computer's words for lines picked in a diff that is another one now. */
const CHANGED = 'The file changed since its diff was shown. Look at it again and pick the lines again.';

/** The columns of a row that stand before the words of a comment. */
const BEFORE_WORDS = 8;

function startKey(open: OpenAt | undefined): string {
  if (typeof open === 'string') return cardKey(open);
  return open ? lineKey(open.last) : '';
}

/** The one being written on exactly these lines, or the one there was no room for. */
function openOn({ loose }: Comments, shown: ReturnType<typeof placedOn>, first: number, last: number): KeptComment | undefined {
  if (loose?.draft) return loose;
  return shown.under.get(last)?.find(({ comment, at }) => comment.draft !== undefined && at.first === first)?.comment;
}

/** The lines to mark: those of the comment being written, else those picked, when they are more than one. */
function chosenOf(target: CommentedDiff, writing: KeptComment | null, row: CommentRow | undefined, range: Range | null): { first: number; last: number } | null {
  if (writing) return shownAt(writing, target.sides) ?? null;
  const span = row?.kind === 'line' ? spanAt(target.parsed, row, range) : null;
  return span && span.count > 1 ? span : null;
}

interface Starting {
  readonly target: CommentedDiff;
  readonly comments: Comments;
  readonly shown: ReturnType<typeof placedOn>;
  readonly dialogs: Dialogs;
}

/** The comment to write on these lines: the one being written, else a new one; none when another file's is in the way. */
function commentOn({ target, comments, shown, dialogs }: Starting, first: number, last: number): KeptComment | undefined {
  const known = openOn(comments, shown, first, last);
  // The one there was no room for may be of another file: its words never show as this one's.
  if (known && (known.repo !== target.repo || known.path !== target.path)) {
    dialogs.notice(`What you wrote on ${nameText(known.path)} is not added yet: there is no room for it.`, 'error');
    return undefined;
  }
  if (known) return known;
  const next = newComment(target, first, last, { id: randomUUID(), at: Date.now() });
  comments.store.open(next);
  return next;
}

function useCursorState(open: OpenAt | undefined, rows: () => readonly CommentRow[]) {
  const { dialogs } = useShell();
  const [selected, setSelected] = useState(() => startKey(open));
  const [range, setRange] = useState<Range | null>(null);
  /** A move without Shift leaves the lines picked. */
  const select = (key: string): void => {
    setSelected(key);
    const row = rows().find((one) => one.key === key);
    setRange((was) => (row?.kind === 'line' && was?.to === row.index ? was : null));
  };
  /** The diff is another one than the lines were picked in: they are picked again. */
  const changed = (): void => {
    setRange(null);
    dialogs.notice(CHANGED, 'error');
  };
  return { selected, select, setSelected, range, setRange, changed };
}

/** The asks that were answered: a pane drawn again does not reopen what was canceled meanwhile. */
const answered = new WeakSet<object>();

/** Opens the field on the lines picked, on mount when that was asked. */
function useOpenAtStart(open: OpenAt | undefined, start: (first: number, last: number, code?: string) => void): void {
  useEffect(() => {
    if (typeof open !== 'object' || answered.has(open)) return;
    answered.add(open);
    start(open.first, open.last, open.code);
  });
}

/** The highlight goes with its line; true when an Enter is not to be taken, as the diff just changed under it. */
function useHeldEnter(parsed: CommentedDiff['parsed'], cursor: ReturnType<typeof useCursorState>): () => boolean {
  const now = useFollowing(parsed, { selected: cursor.selected, setSelected: cursor.setSelected, hasRange: cursor.range !== null, dropRange: () => cursor.setRange(null) });
  return () => {
    const found = now();
    if (found === 'picked') cursor.changed();
    return found !== 'free';
  };
}

export function useCommentState(id: string, target: CommentedDiff, open: OpenAt | undefined) {
  const { dialogs } = useShell();
  const comments = useComments(id);
  const [width, setWidth] = useState(80);
  const [writing, setWriting] = useState<string | null>(null);
  const shown = placedOn(comments.all, target);
  const rows = rowsOf(target.parsed, shown, width - BEFORE_WORDS);
  const cursor = useCursorState(open, () => rows);
  const isEnterHeld = useHeldEnter(target.parsed, cursor);
  const row = rows.find((one) => one.key === cursor.selected);
  const written = comments.all.find((one) => one.id === writing) ?? null;
  const commenting: Commenting = { store: comments.store, dialogs };
  const start = (first: number, last: number, code?: string): void => {
    if (code !== undefined && anchorAt(target.parsed, first, last)?.code !== code) {
      cursor.changed();
      return;
    }
    const next = commentOn({ target, comments, shown, dialogs }, first, last);
    if (!next) return;
    cursor.setSelected(lineKey(last));
    setWriting(next.id);
  };
  useOpenAtStart(open, start);
  const done = (isDone: boolean): void => {
    if (isDone) setWriting(null);
  };
  return {
    rows,
    row,
    written,
    problem: comments.problem,
    count: comments.kept.filter((one) => one.repo === target.repo).length,
    chosen: chosenOf(target, written, row, cursor.range),
    cursor,
    isEnterHeld,
    setWidth,
    start,
    write: (comment: KeptComment, draft: string): void => {
      comments.store.save({ ...comment, draft });
    },
    add: (comment: KeptComment): void => done(addComment(commenting, comment, target.sides)),
    cancel: (comment: KeptComment): void => void cancelComment(commenting, comment).then(done),
    edit: (comment: KeptComment): void => {
      editComment(commenting, comment);
      setWriting(comment.id);
    },
    remove: (comment: KeptComment): void => void removeComment(commenting, comment),
  };
}

export type CommentState = ReturnType<typeof useCommentState>;
