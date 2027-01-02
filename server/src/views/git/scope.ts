// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Changes of a project show: what is not committed, or all that the branch of one of its repositories has more
// than its main one. It holds while the program runs, as the desktop's does while its window is open. And which file a
// comment was asked to be shown in.
import type { CommentSide } from '@axiboard/shared/diff-comment-anchor';
import { createStore, useStore } from '../../ui/store';

/** A comment to show in its diff. */
export interface ShownComment {
  readonly repo: string;
  readonly path: string;
  readonly where: CommentSide;
  readonly id: string;
}

/** By project: the repository whose branch is shown. */
const branches = createStore<ReadonlyMap<string, string>>(new Map());
const asked = new Map<string, ShownComment>();

export const useBranchOf = (projectId: string): string | undefined => useStore(branches).get(projectId);

/** Shows the branch of `repo` in the Changes of the project. */
export function showBranch(projectId: string, repo: string): void {
  branches.set((was) => new Map(was).set(projectId, repo));
}

/** What is not committed was asked for. */
export function leaveBranch(projectId: string): void {
  branches.set((was) => new Map([...was].filter(([id]) => id !== projectId)));
}

/** Asks the Changes to show a comment where it is: on the branch, or among what is not committed. */
export function askComment(projectId: string, comment: ShownComment): void {
  asked.set(projectId, comment);
  if (comment.where === 'branch') showBranch(projectId, comment.repo);
  else leaveBranch(projectId);
}

/** The comment that waits to be shown, if any. */
export const askedComment = (projectId: string): ShownComment | undefined => asked.get(projectId);

/** It is on screen: once is enough. */
export function tookComment(projectId: string): void {
  asked.delete(projectId);
}
