// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The inline Commit Details panel is at most three quarters of the table's height, and its text
// and its files scroll inside it (git-graph.css). Painting the table again
// (a folder folded, Tree/List) keeps them where they were, for the same record.
// paint.tsx calls these around a draw, and re-exports what other modules use of them.
import { fieldsIn } from '../../../common/unknown-values';
import type { GgBody, GgState } from './types';

const GG_INLINE_SCROLLERS = ['.gg-details-text', '.gg-file-tree', '.gg-file-flat-list'];

export function gitGraphDetailsKey(state: GgState): string | null {
  const data = state.detailsData;
  return data ? `${data.mode}:${data.hash || ''}:${data.fromHash || ''}:${data.toHash || ''}` : null;
}

/** Whether the panel can be searched (a test's stand-in may not). */
const searchable = (panel: unknown): boolean => typeof fieldsIn(panel).querySelector === 'function';

/** The inline panel's scroll positions, with the record they belong to. */
export interface GgInlineScrolls {
  key: string | null;
  scrolls: Record<string, number>;
}

export function gitGraphInlineScrolls(body: GgBody, state: GgState): GgInlineScrolls | null {
  const panel = body.querySelector<HTMLElement>('#gg-details-inline');
  if (!panel || !searchable(panel)) return null;
  const scrolls: Record<string, number> = {};
  for (const selector of GG_INLINE_SCROLLERS) {
    const el = panel.querySelector<HTMLElement>(selector);
    if (el && el.scrollTop) scrolls[selector] = el.scrollTop;
  }
  return { key: gitGraphDetailsKey(state), scrolls };
}

/** The inline panel keeps its elements across draws: what the draw does not restore starts at the top, as on a new panel. */
export function gitGraphResetInlineScrolls(body: GgBody, state: GgState, saved: GgInlineScrolls | null): void {
  const panel = body.querySelector<HTMLElement>('#gg-details-inline');
  if (!panel) return;
  const restored = saved && saved.key === gitGraphDetailsKey(state) ? saved.scrolls : {};
  for (const selector of GG_INLINE_SCROLLERS) {
    const el = panel.querySelector<HTMLElement>(selector);
    if (el && el.scrollTop && !(selector in restored)) el.scrollTop = 0;
  }
}

export function gitGraphRestoreInlineScrolls(body: GgBody, state: GgState, saved: GgInlineScrolls | null): void {
  if (!saved || saved.key !== gitGraphDetailsKey(state)) return;
  const panel = body.querySelector<HTMLElement>('#gg-details-inline');
  if (!panel || !searchable(panel)) return;
  for (const [selector, top] of Object.entries(saved.scrolls)) {
    const el = panel.querySelector<HTMLElement>(selector);
    if (el) el.scrollTop = top;
  }
}
