// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of comments asks of the view the diffs are in, which it may not import.
import type { CommentSide, SideDiffs } from './anchor';
import type { KeptComment } from './comments-store';

export interface DiffSource {
  subscribe: (listener: () => void) => () => void;
  /** Another number whenever a diff changed. */
  version: () => number;
  /** Reads the diffs of a file that are not read yet, of those a comment of this side may be in. */
  request: (path: string, side: CommentSide) => void;
  sides: (path: string) => SideDiffs;
  /** The comment under the name its file has now, when Git says it was renamed since. */
  renamed: (comment: KeptComment) => KeptComment;
  /** Puts the diff of a file on screen; the answer is the element it is drawn in. */
  show: (path: string, side: CommentSide) => HTMLElement;
}
