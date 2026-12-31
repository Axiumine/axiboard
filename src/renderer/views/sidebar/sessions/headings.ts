// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The headings of the list of all the sessions, as the grouping combo beside the search field says. A row or a slug
// group stands under the group of its first session: the items keep their order inside a group.
import type { SidebarSession } from '../types';
import type { ItemData, ListHeading } from './model-types';
import type { SessionGrouping } from './env';

/** The session an item is grouped by: a pinned one of a group, else its first. */
function standFor(item: ItemData): SidebarSession | undefined {
  if (item.kind === 'session') return item.session;
  return (item.ordered.find((row) => row.session.starred) ?? item.ordered[0])?.session;
}

/** The items in the order of their groups, and the heading over the first of each, by its id. */
export function underHeadings(items: ItemData[], grouping: SessionGrouping): { items: ItemData[]; headings: Record<string, ListHeading> } {
  const groups = grouping(items.flatMap((item) => standFor(item) ?? []));
  const rankOf = (item: ItemData): number => {
    const id = standFor(item)?.sessionId;
    const rank = groups.findIndex((group) => group.sessions.some((s) => s.sessionId === id));
    return rank < 0 ? groups.length : rank;
  };
  const ranked = items.map((item) => ({ item, rank: rankOf(item) })).sort((a, b) => a.rank - b.rank);
  const headings: Record<string, ListHeading> = {};
  ranked.forEach(({ item, rank }, i) => {
    const group = groups[rank];
    if (group && ranked[i - 1]?.rank !== rank) headings[item.id] = { title: group.title, count: ranked.filter((other) => other.rank === rank).length };
  });
  return { items: ranked.map(({ item }) => item), headings };
}
