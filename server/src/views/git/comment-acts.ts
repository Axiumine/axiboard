// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with a comment: write it, add or save it, cancel, edit and remove, with the desktop's words for what
// came of it. What throws away what was written asks first.
import type { SideDiffs } from '@axiboard/shared/diff-comment-anchor';
import { added, shownAt } from '@axiboard/shared/diff-comment-list';
import type { CommentsStore, KeptComment } from '@axiboard/shared/diff-comment-store';
import { rangeName, removedNote, savedNote } from '@axiboard/shared/diff-comment-words';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

export interface Commenting {
  readonly store: CommentsStore;
  readonly dialogs: Dialogs;
}

const where = (comment: KeptComment): string => `${rangeName(comment)} of ${plainText(comment.path)}`;

/** Adds what is being written, or saves it; false when nothing was: it is empty, or there is no room. */
export function addComment({ store, dialogs }: Commenting, comment: KeptComment, sides: SideDiffs): boolean {
  const text = comment.draft?.trim();
  if (!text || !store.save(added(comment, text), comment)) return false;
  dialogs.notice(savedNote({ ...comment, ...shownAt(comment, sides) }, store.addedIn(comment.repo)));
  return true;
}

/** Whether there are words that would be lost. */
const unsaved = ({ draft, text }: KeptComment): boolean => draft !== undefined && draft.trim() !== '' && draft.trim() !== text;

/** Stops writing: a new comment goes, one that was added stays as it was. False when the user goes on writing. */
export async function cancelComment({ store, dialogs }: Commenting, comment: KeptComment): Promise<boolean> {
  if (unsaved(comment) && !(await dialogs.confirm({ title: 'Discard what you wrote?', text: `What you wrote on ${where(comment)} is lost.`, yes: 'Discard', danger: true }))) return false;
  if (comment.text) {
    const before = { ...comment };
    delete before.draft;
    store.save(before);
    dialogs.notice('Change canceled.');
  } else {
    store.remove(comment.id);
    dialogs.notice('Comment canceled.');
  }
  return true;
}

/** Opens a comment that is there for writing: what it says now, when nothing of it was being changed. */
export function editComment({ store }: Commenting, comment: KeptComment): void {
  if (comment.draft === undefined) store.save({ ...comment, draft: comment.text });
}

export async function removeComment({ store, dialogs }: Commenting, comment: KeptComment): Promise<boolean> {
  const words = comment.text || comment.draft?.trim();
  if (words && !(await dialogs.confirm({ title: 'Remove this comment?', text: `The comment on ${where(comment)} is removed.`, yes: 'Remove', danger: true }))) return false;
  store.remove(comment.id);
  dialogs.notice(removedNote(store.list().filter((one) => one.repo === comment.repo).length));
  return true;
}
