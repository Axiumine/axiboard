// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of buildOverview (session-overview-model.ts): the sessions listed, their cards, one card per slug, the
// groups in their order, and each group's cards cut down to the limits.
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import type { SessionView, ViewSession } from '../../../../shared/src/session-view-model';
import { present } from '../../../common/present';
import { placeOrder } from '../../ui/place-order';
import { addTo, truncateCards } from './card-lists';
import type { Cut } from './card-lists';
import { groupWithLater, laterGroupLast } from './later-group';
import type { OverviewCard, OverviewContext, OverviewGroup, OverviewPrefs } from './session-overview-model';

type Slugged = ViewSession & { slug?: string | null };

const has = (set: Set<string> | null | undefined, id: string): boolean => set?.has(id) === true;

/** The choices as they apply here: a project's page has no project to filter or group by. */
export function viewHere<S extends Slugged>(sessions: S[], prefs: OverviewPrefs, ctx: OverviewContext<S>): OverviewPrefs {
  const inProject = !!ctx.inProject;
  const folderKeys = inProject ? new Set(sessions.map((session) => ctx.folderOf(session).key)) : null;
  return SessionViewModel.scopeView(prefs, { inProject, folderKeys });
}

/** Which sessions are listed (open ones always, closed ones when asked for or searched), then the filters. */
function listed<S extends Slugged>(sessions: S[], view: OverviewPrefs, ctx: OverviewContext<S>): S[] {
  const searching = !!ctx.searchIds;
  return sessions.filter((session) => {
    const id = session.sessionId;
    if (has(ctx.excludeIds, id) || has(ctx.leftOut, id)) return false;
    if (ctx.searchIds && !ctx.searchIds.has(id)) return false;
    return SessionViewModel.isListed(session, view, { isOpen: ctx.isOpen(id), searching }) && SessionViewModel.passesFilters(session, view.filters, ctx);
  });
}

export function listedCards<S extends Slugged>(sessions: S[], view: OverviewPrefs, ctx: OverviewContext<S>): OverviewCard<S>[] {
  return listed(sessions, view, ctx).map((session) => ({
    ...SessionViewModel.sessionCard(session, ctx),
    live: ctx.isOpen(session.sessionId),
    earlier: 0,
    earlierIds: [],
  }));
}

/** The latest closed card of each slug. */
function latestOfSlugs<S extends Slugged>(cards: OverviewCard<S>[]): Map<string, OverviewCard<S>> {
  const latestBySlug = new Map<string, OverviewCard<S>>();
  for (const card of cards) {
    const slug = card.session.slug;
    if (card.live || !slug) continue;
    const latest = latestBySlug.get(slug);
    if (!latest || card.sortTime > latest.sortTime) latestBySlug.set(slug, card);
  }
  return latestBySlug;
}

/** Closed sessions sharing a slug: the latest stays, the others count as "earlier". */
export function oneCardPerSlug<S extends Slugged>(cards: OverviewCard<S>[]): OverviewCard<S>[] {
  const latestBySlug = latestOfSlugs(cards);
  const shown: OverviewCard<S>[] = [];
  const earlierOf = new Map<OverviewCard<S>, OverviewCard<S>[]>();
  for (const card of cards) {
    const slug = card.session.slug;
    if (card.live || !slug) {
      shown.push(card);
      continue;
    }
    const latest = present(latestBySlug.get(slug), 'latest card of its slug');
    if (card === latest) {
      shown.push(card);
      continue;
    }
    latest.earlier++;
    addTo(earlierOf, latest, card);
  }
  for (const [latest, earlier] of earlierOf) {
    const newestFirst = [...earlier];
    newestFirst.sort((a, b) => b.sortTime - a.sortTime);
    latest.earlierIds = newestFirst.map((card) => card.id);
  }
  return shown;
}

/** The groups, in the order of their first card (by the sort) unless the kind has a fixed order. */
export function orderedGroups<S extends Slugged>(shown: OverviewCard<S>[], view: OverviewPrefs, ctx: OverviewContext<S>): OverviewGroup<S>[] {
  const groups: OverviewGroup<S>[] = groupWithLater(SessionViewModel.sortCards(shown, view.sort), view.group.by, ctx).map((group) => ({ ...group, older: [] }));
  // Groups ordered by their first card keep the places of the last render
  // until a re-sort, as cards do: known ones in their old order, new ones on
  // top, the one with the newest first card first.
  if (SessionViewModel.fixedGroups(view.group.by) || ctx.resort || !ctx.previousGroups) return groups;
  const position = new Map(ctx.previousGroups.map((key, i) => [key, i]));
  const newest = (group: OverviewGroup<S>): number => present(group.cards[0], 'first card of a group').sortTime;
  groups.sort((a, b) => placeOrder(position.get(a.key), position.get(b.key)) ?? newest(b) - newest(a));
  // "No project", and "Not started by a session" of Launched by, stay last.
  return laterGroupLast(groups);
}

/** How a group's cards are cut: everything shown by a search or a filter, and the order they take. */
export interface Cutting<S extends Slugged> {
  showAll: boolean;
  sort: SessionView['sort'];
  order: (cards: OverviewCard<S>[], how: { sort: SessionView['sort']; resort: boolean; previousIds: string[] | null }) => OverviewCard<S>[];
}

/** Per group: the order of its cards, then the closed ones cut down to the limits. */
export function cutGroup<S extends Slugged>(group: OverviewGroup<S>, ctx: OverviewContext<S>, { showAll, sort, order }: Cutting<S>): void {
  // A session just started has no place yet, whatever an earlier render gave it.
  const ids = ctx.previousOrder?.get(group.key);
  const previousIds = ids && ctx.newIds?.size ? ids.filter((id) => !ctx.newIds?.has(id)) : ids;
  const ordered = order(group.cards, { sort, resort: ctx.resort === true, previousIds: previousIds ?? null });
  const closed = ordered.filter((card) => !card.live);
  const hasOpen = closed.length < ordered.length;
  // truncateRenderItems shows a list's older rows when it shows none, and
  // counts running rows against visibleCount. Open cards are neither held
  // back nor spend closed places, so with some a running stand-in goes first.
  const standIn = { running: true, pinned: true, sortTime: ctx.now };
  const result = truncateCards<Cut>(hasOpen ? [standIn, ...closed] : closed, {
    showAll: showAll || has(ctx.expanded, group.key),
    visibleCount: ctx.visibleCount + (hasOpen ? 1 : 0),
    maxAgeDays: ctx.maxAgeDays,
    now: ctx.now,
  });
  const visible = new Set<Cut>(result.visible);
  group.cards = ordered.filter((card) => card.live || visible.has(card));
  group.older = closed.filter((card) => result.older.includes(card));
}
