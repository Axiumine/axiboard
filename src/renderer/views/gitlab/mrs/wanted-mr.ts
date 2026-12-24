// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge request the user asked to see before the Merge Requests view was open (a row of the project's Overview): the
// view opens its page when it comes on screen, in place of the list, and says so when it is not open any more. The page of
// a new one is asked for in the same way.
import { Wanted } from '../../git-workspace/wanted';

export interface WantedMr {
  iid: number;
  /** It is not open any more: what the user pressed shows an old state. Null when that said it was merged. */
  onGone: (() => void) | null;
}

export const wantedMrs = new Wanted<WantedMr>();

/** Where the page of a new one is wanted. */
export const newMrs = new Wanted<true>();
