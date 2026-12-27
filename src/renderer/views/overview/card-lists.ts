// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists the Session Overview's model builds its cards in: what the list's truncation (sidebar/session-list.ts) is
// given for a card, and the small steps over the lists of cards.
import { truncateRenderItems as truncateListItems } from '../sidebar/session-list';

/** What the list's truncation reads of a card, or of the stand-in that goes first. */
export interface Cut {
  sortTime: number;
  pinned: boolean;
  running: boolean;
}

/** The list's truncation (session-list.ts) over items it knows as `T`s: a row of it has an element, unread here. */
function truncateCards<T extends Cut>(items: T[], options: { showAll: boolean; visibleCount: number; maxAgeDays: number; now?: number }): { visible: T[]; older: T[] } {
  const rows = items.map((item) => ({ sortTime: item.sortTime, pinned: item.pinned, running: item.running, element: { id: '' }, item }));
  const { visible, older } = truncateListItems(rows, options);
  return { visible: visible.map((row) => row.item), older: older.map((row) => row.item) };
}

/** `item` at the end of the list `map` holds under `key`, which is made when there is none. */
function addTo<K, V>(map: Map<K, V[]>, key: K, item: V): void {
  const list = map.get(key) ?? [];
  list.push(item);
  map.set(key, list);
}

export { addTo, truncateCards };
