// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page keeps about one request's conflicts. The resolution made from the choices and the first prompt of a
// session started to resolve them are shared with Axiboard Server (shared/src/pull-conflicts-model.ts).
import type { BlockChoice, ConflictsAnswer, ResolveAnswer } from '../../../common/pull-conflicts';

export { blockKey, choicesOf, conflictItem, conflictPrompt } from '../../../../shared/src/pull-conflicts-model';

/** What is known and chosen about one request's conflicts, kept while its head commit stays the same. */
export interface Kept {
  /** The head commit it is about. */
  head: string | null | undefined;
  open: boolean;
  /** Resolving by hand: the choices are drawn. */
  hand: boolean;
  reading: boolean;
  found: ConflictsAnswer | null;
  /** The choices made, by the path (a side's file) or by `blockKey` (a conflict). */
  drafts: Map<string, BlockChoice>;
  confirming: boolean;
  pushing: boolean;
  sent: ResolveAnswer | null;
  /** Raised at each change, for the pages in sight to draw it. */
  version: number;
  pages: Set<() => void>;
}

export const emptyKept = (head: string | null | undefined): Kept => ({ head, open: false, hand: false, reading: false, found: null, drafts: new Map(), confirming: false, pushing: false, sent: null, version: 0, pages: new Set() });

export function changed(kept: Kept): void {
  kept.version += 1;
  for (const paint of kept.pages) paint();
}
