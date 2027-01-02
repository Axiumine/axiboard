// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the diffs of a project, kept on the disk of this computer (localStorage), so that they outlive the
// window and the app, and shown alike in every window. Only this module knows where they are kept.
import { CommentsStore, goneComments, type CommentsStorage } from '../../../../shared/src/diff-comment-store';

export type { KeptComment } from '../../../../shared/src/diff-comment-store';

/** Read at every call: a window that may keep nothing throws then, and has none. */
const disk: CommentsStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

const stores = new Map<string, CommentsStore>();

const onStorage = ({ key }: StorageEvent): void => {
  for (const store of stores.values()) store.onStorage(key);
};

/** The comments of a project: one store for all the views of a window. */
export function commentsStore(projectId: string): CommentsStore {
  let store = stores.get(projectId);
  if (!store) {
    store = new CommentsStore(projectId, disk);
    stores.set(projectId, store);
    // Adding it again changes nothing: it is one and the same function.
    window.addEventListener('storage', onStorage);
  }
  return store;
}

/** Once a window: the projects are not read at every view that opens. */
let isTidy = false;

/** For tests: as in a window just opened. */
export function resetStores(): void {
  stores.clear();
  isTidy = false;
}

/** Takes away the comments of the projects that are no more. `projectId` is on screen: a list without it is not one of all. */
export async function forgetGoneProjects(projectId: string, projects: () => Promise<readonly { id: string }[] | null>): Promise<void> {
  if (isTidy) return;
  const gone = await goneComments(Object.keys(localStorage), projectId, projects);
  if (!gone) return;
  isTidy = true;
  for (const key of gone) localStorage.removeItem(key);
}
