// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge request the user asked to see before the Merge Requests view was open (a row of the project's Overview): the
// view opens its page when it comes on screen, in place of the list.

const wanted = new Map<string, number>();

const keyOf = (projectId: string, path: string): string => `${projectId}\n${path}`;

/** Ask the view of the folder at `path` to open the merge request `iid` when it shows. */
export function wantMr(projectId: string, path: string, iid: number): void {
  wanted.set(keyOf(projectId, path), iid);
}

/** The merge request wanted there, once: null when there is none. */
export function takeWantedMr(projectId: string, path: string): number | null {
  const key = keyOf(projectId, path);
  const iid = wanted.get(key) ?? null;
  wanted.delete(key);
  return iid;
}
