// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge request the user asked to see before the Merge Requests view was open (a row of the project's Overview): the
// view opens its page when it comes on screen, in place of the list, and says so when it is not open any more. The page of
// a new one is asked for in the same way.

export interface WantedMr {
  iid: number;
  /** It is not open any more: what the user pressed shows an old state. */
  onGone: () => void;
}

const wanted = new Map<string, WantedMr>();

const keyOf = (projectId: string, path: string): string => `${projectId}\n${path}`;

/** Ask the view of the folder at `path` to open this merge request when it shows. */
export function wantMr(projectId: string, path: string, mr: WantedMr): void {
  wanted.set(keyOf(projectId, path), mr);
}

/** The merge request wanted there, once: null when there is none. */
export function takeWantedMr(projectId: string, path: string): WantedMr | null {
  const key = keyOf(projectId, path);
  const mr = wanted.get(key) ?? null;
  wanted.delete(key);
  return mr;
}

const wantedNew = new Set<string>();

/** Ask the view of the folder at `path` to open the page of a new merge request when it shows. */
export function wantNewMr(projectId: string, path: string): void {
  wantedNew.add(keyOf(projectId, path));
}

/** Whether that page is wanted there, once. */
export const takeWantedNewMr = (projectId: string, path: string): boolean => wantedNew.delete(keyOf(projectId, path));
