// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bringing a Git Graph record's inline panel into view. A leaf: it imports no module of the view.
import type { GgState } from './types';

/** What of the tab's state decides the scroll; auto-center is on unless it is false. */
type Scrolled = Pick<GgState, 'detailsJustOpened' | 'detailsLoading'> & { autoCenterDetails?: boolean };

/** Brings the inline panel into view exactly once per open, when its details
 * have arrived (the "Loading…" placeholder is a fraction of their height), not
 * on every later repaint of an already-open panel: `state.detailsJustOpened`
 * is set by gitGraphOpenDetails/OpenComparison and cleared here. With
 * auto-center on, the clicked row and its panel are centered in the table, or
 * the row goes to the top if they are taller than the table; with it off, the
 * table only scrolls as far as it takes for the panel to show. Only the table
 * scrolls, never the tab around it. A docked panel is always in view. */
export function gitGraphMaybeAutoCenterDetails(state: Scrolled, container: HTMLElement | null): void {
  if (!state.detailsJustOpened || state.detailsLoading) return;
  state.detailsJustOpened = false;
  const wrap = container && 'closest' in container ? container.closest<HTMLElement>('.gg-table-wrap') : null;
  if (!wrap || !container) return;
  const head = wrap.querySelector<HTMLElement>('.gg-thead');
  const headHeight = head ? head.offsetHeight : 0;
  const origin = wrap.getBoundingClientRect().top - wrap.scrollTop;
  const top = firstOfRecord(container).getBoundingClientRect().top - origin;
  const bottom = container.getBoundingClientRect().bottom - origin;
  const span = { top, bottom, headHeight };
  if (state.autoCenterDetails !== false) centerRecord(wrap, span);
  else showRecord(wrap, span);
}

/** The clicked row above the panel, or the panel itself when no row is there. */
function firstOfRecord(container: HTMLElement): Element {
  const row = container.previousElementSibling;
  const maybe: Partial<Element> | null = row;
  return row && maybe?.classList?.contains('gg-row') ? row : container;
}

/** Where the row and its panel are in the table's content, and how tall its head is. */
interface RecordSpan {
  top: number;
  bottom: number;
  headHeight: number;
}

function centerRecord(wrap: HTMLElement, { top, bottom, headHeight }: RecordSpan): void {
  const room = wrap.clientHeight - headHeight - (bottom - top);
  wrap.scrollTop = Math.max(0, top - headHeight - Math.max(0, room / 2));
}

function showRecord(wrap: HTMLElement, { top, bottom, headHeight }: RecordSpan): void {
  if (top - headHeight < wrap.scrollTop) {
    wrap.scrollTop = Math.max(0, top - headHeight);
  } else if (bottom > wrap.scrollTop + wrap.clientHeight) {
    wrap.scrollTop = Math.min(top - headHeight, bottom - wrap.clientHeight);
  }
}
