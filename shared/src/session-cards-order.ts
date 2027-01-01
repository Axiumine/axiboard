// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The order of a list of sessions and what of it is held back: rows and groups that keep the places they had, new ones
// on top, and "+ N older". The desktop's lists and Session Overview, and the terminal's, are built on it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import * as SessionViewModel from './session-view-model';

/** A row of a list as the ordering and the truncation see it. */
export interface RenderItem<E extends { id: string } = { id: string }> {
  sortTime: number;
  pinned: boolean;
  running: boolean;
  element: E;
}

/**
 * The order of two items by the places they had in the last render: the ones that had a place keep their order, the
 * ones that had none go before them. `null` when neither had one (the caller's own order decides).
 */
function placeOrder(aPlace: number | undefined, bPlace: number | undefined): number | null {
  if (aPlace !== undefined && bPlace !== undefined) return aPlace - bPlace;
  if (aPlace === undefined && bPlace !== undefined) return -1;
  if (aPlace !== undefined && bPlace === undefined) return 1;
  return null;
}

/** A sort of sessions or render items: `recent` is the time alone, `priority` puts running and pinned first. */
function compareByOrder<T>(order: string, priorityOf: (item: T) => number, timeOf: (item: T) => number): (a: T, b: T) => number {
  return (a, b) => {
    if (order === 'priority') {
      const diff = priorityOf(b) - priorityOf(a);
      if (diff) return diff;
    }
    return timeOf(b) - timeOf(a);
  };
}

/**
 * Put render items ({ sortTime, pinned, running, element: { id } }) in order.
 * With `resort`, or no earlier order for this list, by the chosen order. Else
 * rows keep the places they had (`previousIds`) so nothing jumps while you
 * work, and new rows go on top.
 */
function orderRenderItems<T extends RenderItem>(items: T[], { order, resort, previousIds }: { order: string; resort?: boolean | undefined; previousIds?: string[] | null | undefined }): T[] {
  if (resort || !previousIds) {
    return [...items].sort(
      compareByOrder<T>(
        order,
        (i) => SessionViewModel.priority(i.pinned, i.running),
        (i) => i.sortTime,
      ),
    );
  }
  const orderIndex = new Map(previousIds.map((id, i) => [id, i]));
  return [...items].sort((a, b) => placeOrder(orderIndex.get(a.element.id), orderIndex.get(b.element.id)) ?? b.sortTime - a.sortTime);
}

/**
 * Split ordered render items into the ones shown and the "+ N older" rest.
 * Running and pinned rows always show; the others fill `visibleCount` places
 * and must be newer than `maxAgeDays`. With `showAll` (a search or a filter is
 * on) nothing is held back. A list with nothing shown shows its older rows.
 */
function truncateRenderItems<T extends RenderItem>(items: T[], { showAll, visibleCount, maxAgeDays, now = Date.now() }: { showAll: boolean; visibleCount: number; maxAgeDays: number; now?: number }): { visible: T[]; older: T[] } {
  if (showAll) return { visible: items, older: [] };
  let visible: T[] = [];
  let older: T[] = [];
  let count = 0;
  const ageCutoff = now - maxAgeDays * 86400000;
  for (const item of items) {
    if (item.running || item.pinned || (count < visibleCount && item.sortTime >= ageCutoff)) {
      visible.push(item);
      count++;
    } else {
      older.push(item);
    }
  }
  if (visible.length === 0 && older.length > 0) {
    visible = older;
    older = [];
  }
  return { visible, older };
}

export { compareByOrder, orderRenderItems, placeOrder, truncateRenderItems };
