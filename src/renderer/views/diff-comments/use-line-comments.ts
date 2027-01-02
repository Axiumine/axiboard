// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments of the diff on screen: which line each one is under, what its buttons do, and where the focus goes after.
// What is being written is kept at every key, as a comment that was not added yet.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import { added, newComment, placedOn, shownAt, type CommentedDiff, type ShownComments } from '../../../../shared/src/diff-comment-list';
import { removedNote, savedNote } from './comment-words';
import { commentsStore, type KeptComment } from './comments-store';

/** The diff on screen. */
export type CommentTarget = CommentedDiff;

export interface LineComments extends ShownComments {
  /** What keeps them from being saved; '' for nothing. */
  problem: string;
  start: (first: number, last: number) => void;
  write: (comment: KeptComment, draft: string) => void;
  add: (comment: KeptComment) => void;
  cancel: (comment: KeptComment) => void;
  edit: (comment: KeptComment) => void;
  remove: (comment: KeptComment) => void;
}

const plusOf = (line: number): string => `.git-dl[data-line="${line}"] .git-dl-add`;
const fieldOf = ({ id }: KeptComment): string => `[data-comment="${id}"] textarea`;
const editOf = ({ id }: KeptComment): string => `[data-comment="${id}"] .git-comment-edit`;
const ANY_PLUS = '.git-dl-add[tabindex="0"]';

/** The first of these that is in the pane gets the focus. */
function focusOn(pane: HTMLElement | null, selectors: readonly string[]): void {
  const found = selectors.map((one) => pane?.querySelector<HTMLElement>(one)).find((one) => !!one);
  found?.focus();
}

/** Moves the focus once what was asked for is drawn. */
function useFocusAfterDraw(pane: RefObject<HTMLElement | null>) {
  const wanted = useRef<readonly string[]>([]);
  useEffect(() => {
    if (!wanted.current.length) return;
    const selectors = wanted.current;
    wanted.current = [];
    focusOn(pane.current, selectors);
  });
  return wanted;
}

function useComments(projectId: string) {
  const store = commentsStore(projectId);
  const kept = useSyncExternalStore(store.subscribe, store.list, store.list);
  const loose = useSyncExternalStore(store.subscribe, store.loose, store.loose);
  const problem = useSyncExternalStore(store.subscribe, store.problem, store.problem);
  return { store, all: loose ? [...kept, loose] : kept, loose, problem };
}

type Comments = ReturnType<typeof useComments>;
/** Asks for the focus to go, once the view is drawn again, to the first of these that is there. */
type FocusNext = (...selectors: string[]) => void;

/** What the buttons of a comment that is there already do. */
function changesOf({ store }: Comments, { sides }: CommentTarget, focusNext: FocusNext): Pick<LineComments, 'write' | 'add' | 'cancel' | 'edit' | 'remove'> {
  const backToLine = (comment: KeptComment): void => {
    const at = shownAt(comment, sides);
    focusNext(...(at ? [plusOf(at.last)] : []), ANY_PLUS);
  };
  const drop = (comment: KeptComment, note: () => string): void => {
    backToLine(comment);
    store.remove(comment.id);
    store.tellDone(comment.repo, note());
  };
  return {
    write: (comment, draft) => {
      store.save({ ...comment, draft });
    },
    add: (comment) => {
      const text = comment.draft?.trim();
      if (!text || !store.save(added(comment, text), comment)) return;
      backToLine(comment);
      store.tellDone(comment.repo, savedNote({ ...comment, ...shownAt(comment, sides) }, store.addedIn(comment.repo)));
    },
    cancel: (comment) => {
      if (!comment.text) {
        drop(comment, () => 'Comment canceled.');
        return;
      }
      const before = { ...comment };
      delete before.draft;
      focusNext(editOf(comment));
      store.save(before);
      store.tellDone(comment.repo, 'Change canceled.');
    },
    edit: (comment) => {
      focusNext(fieldOf(comment));
      store.save({ ...comment, draft: comment.text });
      store.tellDone(comment.repo, '');
    },
    remove: (comment) => {
      drop(comment, () => removedNote(store.list().filter((one) => one.repo === comment.repo).length));
    },
  };
}

/** What can be done with the comments of the diff on screen; null when it takes none. */
export function useLineComments(projectId: string, target: CommentTarget | null, pane: RefObject<HTMLElement | null>): LineComments | null {
  const comments = useComments(projectId);
  const wanted = useFocusAfterDraw(pane);
  if (!target) return null;
  const { store, all, loose, problem } = comments;
  const shown = placedOn(all, target);
  const focusNext: FocusNext = (...selectors) => {
    wanted.current = selectors;
  };
  /** The one being written on exactly these lines, or the one there was no room for. */
  const openOn = (first: number, last: number): KeptComment | undefined => {
    if (loose?.draft) return loose;
    return shown.under.get(last)?.find(({ comment, at }) => comment.draft !== undefined && at.first === first)?.comment;
  };
  return {
    ...shown,
    ...changesOf(comments, target, focusNext),
    problem,
    start: (first, last) => {
      const open = openOn(first, last);
      if (open) {
        focusOn(pane.current, [fieldOf(open)]);
        return;
      }
      const next = newComment(target, first, last, { id: crypto.randomUUID(), at: Date.now() });
      focusNext(fieldOf(next));
      store.open(next);
    },
  };
}
