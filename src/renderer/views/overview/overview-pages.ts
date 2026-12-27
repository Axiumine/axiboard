// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which of the model's groups and cards a render of the Session Overview (overview.ts) shows: collapsed groups and pages.
import { outer, openTerminals, ovState } from './overview-state';
import type { DrawnCard, DrawnGroup, DrawnLayout, OverviewSession, ShownGroup } from './overview-types';
import type { OverviewPrefs, OverviewResult } from './session-overview-model';

/** Places are kept for every card the model gave, drawn or not, held back or not; and what the results bar counts. */
export function rememberModel(model: OverviewResult<OverviewSession>): void {
  ovState.previousOrder = outer.overviewPlaces(model.groups);
  ovState.previousGroups = model.groups.map(group => group.key);
  ovState.results = {
    total: model.total,
    runningIds: model.groups.flatMap(group => group.cards.filter(card => card.running).map(card => card.id)),
  };
}

// Live cards need their terminal. Closed cards, and a last "+ N older" card in
// each group that holds some back, are drawn by session-overview-closed.js.
function drawnGroups(groups: OverviewResult<OverviewSession>['groups']): DrawnGroup[] {
  return groups
    .map((group): DrawnGroup => ({
      ...group,
      cards: [
        ...group.cards.filter(card => (card.live ? openTerminals().has(card.id) : true)),
        ...(group.older.length ? [{ kind: 'older' as const, groupKey: group.key, count: group.older.length }] : []),
      ],
    }))
    .filter(group => group.cards.length > 0);
}

/** How the cards are paged: how many on a page, and whether they are paged at all. */
interface Paging {
  paged: boolean;
  perPage: number;
}

/** The pages there are and the one shown, and where each card is; the cards of this page. */
function paginate(flat: DrawnCard[], prefs: OverviewPrefs, { paged, perPage }: Paging): Set<DrawnCard> {
  ovState.pages = paged ? outer.layoutGeometry(prefs.layout, { width: 1, height: 1, count: flat.length }).pages : 1;
  ovState.page = Math.min(Math.max(0, ovState.page), ovState.pages - 1);
  const onPage = new Set(paged ? outer.pageSlice(flat, ovState.page, perPage) : flat);
  // A "+ N older" card takes a place on its page, but the keys never land on it.
  ovState.pageOf = new Map(flat.flatMap((card, i): [string, number][] => (card.id ? [[card.id, paged ? Math.floor(i / perPage) : 0]] : [])));
  ovState.order = flat.flatMap(card => (card.id ? [card.id] : []));
  return onPage;
}

/** The groups on this page. A collapsed group shows its header on the page its place falls on. */
function groupsOnPage(groups: DrawnGroup[], collapsed: Set<string>, onPage: Set<DrawnCard>, { paged, perPage }: Paging): ShownGroup[] {
  const shown: ShownGroup[] = [];
  let index = 0;
  for (const group of groups) {
    if (collapsed.has(group.key)) {
      const groupPage = paged ? Math.min(Math.floor(index / perPage), ovState.pages - 1) : 0;
      if (groupPage === ovState.page) shown.push({ group, cards: [], collapsed: true });
      continue;
    }
    index += group.cards.length;
    const cards = group.cards.filter(card => onPage.has(card));
    if (cards.length) shown.push({ group, cards, collapsed: false });
  }
  return shown;
}

export function layOutModel(model: OverviewResult<OverviewSession>, prefs: OverviewPrefs): DrawnLayout {
  const grouped = prefs.group.by !== 'none' || model.groups.some(group => group.last);
  const carousels = prefs.group.by !== 'none' && prefs.group.display === 'carousels';
  const paged = prefs.layout.mode === 'grid-fit' && !carousels;
  const collapsed = new Set(grouped ? prefs.group.collapsed : []);
  const groups = drawnGroups(model.groups);
  // Pages: the cards of open groups, in order, perPage at a time.
  const flat = groups.flatMap(group => (collapsed.has(group.key) ? [] : group.cards));
  const paging: Paging = { paged, perPage: prefs.layout.cols * prefs.layout.rows };
  const onPage = paginate(flat, prefs, paging);
  return { shown: groupsOnPage(groups, collapsed, onPage, paging), grouped, carousels, paged };
}
