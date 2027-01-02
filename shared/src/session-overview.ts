// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's model: which sessions become cards, one for each slug, how they are grouped and ordered with
// the places they had kept, and what is held back behind "+ N older". The desktop's Session Overview (views/overview)
// and the terminal's are built on it; what each filter, sort and grouping does is session-view-model's.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { orderRenderItems, placeOrder, truncateRenderItems } from './session-cards-order';
import { groupWithLater, laterGroupLast } from './session-later-group';
import * as SessionViewModel from './session-view-model';
import { matcherOf } from './list-search';
import type { TextSearch } from './list-search';
import type { ListContext, SessionCard, SessionFilters, SessionGroup, SessionView, ViewSession } from './session-view-model';

export type OverviewLayoutMode = 'grid-fit' | 'grid-down' | 'grid-across' | 'rows' | 'columns';

export type OverviewCard<S extends ViewSession = ViewSession> = SessionCard<S> & {
  live: boolean;
  earlier: number;
  earlierIds: string[];
};

export type OverviewGroup<S extends ViewSession = ViewSession> = SessionGroup<OverviewCard<S>> & { older: OverviewCard<S>[] };

/** What the page knows (the shared ListContext) and what it has set aside, kept in place or cut. */
export type OverviewContext<S extends ViewSession = ViewSession> = ListContext<S> & {
  isSetAside?(session: S): boolean;
  leftOut?: Set<string>;
  excludeIds?: Set<string>;
  resort?: boolean;
  previousOrder?: Map<string, string[]>;
  previousGroups?: string[];
  expanded?: Set<string>;
  newIds?: Set<string>;
  visibleCount: number;
  maxAgeDays: number;
};

export interface OverviewResult<S extends ViewSession = ViewSession> {
  groups: OverviewGroup<S>[];
  total: number;
  running: number;
}

const OVERVIEW_LAYOUTS: [OverviewLayoutMode, string][] = [
  ['grid-fit', 'Grid (fit)'],
  ['grid-down', 'Grid, scroll down'],
  ['grid-across', 'Grid, scroll across'],
  ['rows', 'Rows'],
  ['columns', 'Columns'],
];
const OVERVIEW_LIMITS = {
  cols: [1, 8],
  rows: [1, 6],
  cardWidth: [320, 1600],
  cardHeight: [200, 1200],
  n: [1, 20],
} satisfies Record<string, [number, number]>;

// ---- Search ----

/** What of a session its row and its card show, as the search by title reads it. */
export interface Titled {
  name?: unknown;
  aiTitle?: unknown;
  summary?: unknown;
  agentName?: unknown;
}

/**
 * Whether the title a session row shows, or the name of its agent, contains the query. It catches the sessions the
 * search index has not seen: terminals, and sessions with no transcript yet, which are often the ones still running.
 */
function titleMatches(session: Titled, query: string, options?: TextSearch): boolean {
  const matches = matcherOf(query, options);
  return [session.name, session.aiTitle, session.summary, session.agentName].some((text) => typeof text === 'string' && matches(text));
}

// ---- Cards ----

type Slugged = ViewSession & { slug?: string | null };

const has = (set: Set<string> | null | undefined, id: string): boolean => set?.has(id) === true;

/** The choices as they apply here: a project's page has no project to filter or group by. */
function viewHere<S extends Slugged, V extends SessionView>(sessions: S[], prefs: V, ctx: OverviewContext<S>): V {
  const inProject = !!ctx.inProject;
  const folderKeys = inProject ? new Set(sessions.map((session) => ctx.folderOf(session).key)) : null;
  return SessionViewModel.scopeView(prefs, { inProject, folderKeys });
}

/** Which sessions are listed (open ones always, closed ones when asked for or searched), then the filters. */
function listed<S extends Slugged>(sessions: S[], view: SessionView, ctx: OverviewContext<S>): S[] {
  const searching = !!ctx.searchIds;
  return sessions.filter((session) => {
    const id = session.sessionId;
    if (has(ctx.excludeIds, id) || has(ctx.leftOut, id)) return false;
    if (ctx.searchIds && !ctx.searchIds.has(id)) return false;
    return SessionViewModel.isListed(session, view, { isOpen: ctx.isOpen(id), searching }) && SessionViewModel.passesFilters(session, view.filters, ctx);
  });
}

function listedCards<S extends Slugged>(sessions: S[], view: SessionView, ctx: OverviewContext<S>): OverviewCard<S>[] {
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
function oneCardPerSlug<S extends Slugged>(cards: OverviewCard<S>[]): OverviewCard<S>[] {
  const latestBySlug = latestOfSlugs(cards);
  const shown: OverviewCard<S>[] = [];
  const earlierOf = new Map<OverviewCard<S>, OverviewCard<S>[]>();
  for (const card of cards) {
    const slug = card.session.slug;
    const latest = card.live || !slug ? undefined : latestBySlug.get(slug);
    if (!latest || latest === card) {
      shown.push(card);
      continue;
    }
    latest.earlier++;
    const earlier = earlierOf.get(latest) ?? [];
    earlier.push(card);
    earlierOf.set(latest, earlier);
  }
  for (const [latest, earlier] of earlierOf) {
    const newestFirst = [...earlier];
    newestFirst.sort((a, b) => b.sortTime - a.sortTime);
    latest.earlierIds = newestFirst.map((card) => card.id);
  }
  return shown;
}

/** The time of a group's first card. */
const firstTime = (group: OverviewGroup): number => Math.max(0, ...group.cards.slice(0, 1).map((card) => card.sortTime));

/** The groups, in the order of their first card (by the sort) unless the kind has a fixed order. */
function orderedGroups<S extends Slugged>(shown: OverviewCard<S>[], view: SessionView, ctx: OverviewContext<S>): OverviewGroup<S>[] {
  const groups: OverviewGroup<S>[] = groupWithLater(SessionViewModel.sortCards(shown, view.sort), view.group.by, ctx).map((group) => ({ ...group, older: [] }));
  // Groups ordered by their first card keep the places of the last render
  // until a re-sort, as cards do: known ones in their old order, new ones on
  // top, the one with the newest first card first.
  if (SessionViewModel.fixedGroups(view.group.by) || ctx.resort || !ctx.previousGroups) return groups;
  const position = new Map(ctx.previousGroups.map((key, i) => [key, i]));
  groups.sort((a, b) => placeOrder(position.get(a.key), position.get(b.key)) ?? firstTime(b) - firstTime(a));
  // "No project", and "Not started by a session" of Launched by, stay last.
  return laterGroupLast(groups);
}

/**
 * Put cards in order. With `resort`, or no earlier order (`previousIds`), by
 * `sort` ({ by, dir }, SessionViewModel.sortCards). Else the cards keep their
 * places and new live ones go on top, newest first, as orderRenderItems puts
 * rows; closed ones not placed before (they came in on their own) go after
 * them, in the sort's order: they are not new sessions.
 */
function orderCards<C extends OverviewCard>(cards: C[], { sort, resort, previousIds }: { sort: SessionView['sort']; resort?: boolean; previousIds?: string[] | null }): C[] {
  if (!cards.length || resort || !previousIds) return SessionViewModel.sortCards(cards, sort);
  const known = new Set(previousIds);
  const items = cards.map((card) => ({ sortTime: card.sortTime, pinned: card.pinned, running: card.running, element: { id: card.id }, card }));
  const placed = items.filter((item) => item.card.live || known.has(item.card.id));
  const broughtIn = cards.filter((card) => !card.live && !known.has(card.id));
  return [...orderRenderItems(placed, { order: 'recent', previousIds }).map((item) => item.card), ...SessionViewModel.sortCards(broughtIn, sort)];
}

/** How a group's cards are cut: everything shown by a search or a filter, and the order they take. */
interface Cutting {
  showAll: boolean;
  sort: SessionView['sort'];
  order: typeof orderCards;
}

/** What the list's truncation reads of a card, or of the stand-in that goes first. */
interface Cut {
  sortTime: number;
  pinned: boolean;
  running: boolean;
}

/** The list's truncation over items it knows as `T`s: a row of it has an element, unread here. */
function truncateCards<T extends Cut>(items: T[], options: { showAll: boolean; visibleCount: number; maxAgeDays: number; now: number }): { visible: T[]; older: T[] } {
  const rows = items.map((item) => ({ sortTime: item.sortTime, pinned: item.pinned, running: item.running, element: { id: '' }, item }));
  const { visible, older } = truncateRenderItems(rows, options);
  return { visible: visible.map((row) => row.item), older: older.map((row) => row.item) };
}

/** Per group: the order of its cards, then the closed ones cut down to the limits. */
function cutGroup<S extends Slugged>(group: OverviewGroup<S>, ctx: OverviewContext<S>, { showAll, sort, order }: Cutting): void {
  // A session just started has no place yet, whatever an earlier render gave it.
  const ids = ctx.previousOrder?.get(group.key);
  const started = ctx.newIds;
  const previousIds = ids && started?.size ? ids.filter((id) => !started.has(id)) : ids;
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

/** What buildOverviewGroups calls that a page may stand in for: whether a filter is set, and the order of the cards. */
export interface OverviewCalls {
  filtersActive(view: { filters: SessionFilters }): boolean;
  order: typeof orderCards;
}

const CALLS: OverviewCalls = { filtersActive: (view) => SessionViewModel.filtersActive(view.filters), order: orderCards };

/**
 * The cards the overview shows, in groups. `sessions` are all the sessions
 * known (a project's, on its Cards); `ctx` says which are open, what state
 * they are in, what the page has set aside and, with `inProject`, that it is a
 * project's. `total` and `running` count
 * the sessions that pass the filters, before the slug and "+ N older" cuts:
 * "N results" and "Stop N running". A group's `older` holds the closed cards
 * left out of it, for its "+ N older" card; a card's `placeLabel` is what the
 * "Folder or project" sort reads, and its `earlier` and `earlierIds` count and
 * list (newest first) the closed sessions of its slug it stands for.
 *
 * Nothing moves until a re-sort: `previousOrder` (group key to card ids, as
 * overviewPlaces gives them) holds the cards' places and `previousGroups`
 * (group keys, in the order of the last render, or undefined) the groups'
 * places; `resort` ignores both. Groups by period and status have a fixed
 * order and ignore `previousGroups`.
 *
 * `newIds` (a Set, optional) are sessions just started: they go on top of
 * their group like any new card, even when an earlier render gave them a place.
 * One did: with closed cards shown, the render between a session's launch and
 * its terminal sees it listed and not open, a closed card brought in after the
 * known ones, and its live card would keep that place. A resumed session is
 * not new and keeps its card's place.
 */
function buildOverviewGroups<S extends Slugged>(sessions: S[], prefs: SessionView, ctx: OverviewContext<S>, calls: OverviewCalls = CALLS): OverviewResult<S> {
  const view = viewHere(sessions, prefs, ctx);
  const cards = listedCards(sessions, view, ctx);
  const total = cards.length;
  const running = cards.filter((card) => card.running).length;
  const groups = orderedGroups(oneCardPerSlug(cards), view, ctx);
  const showAll = !!ctx.searchIds || calls.filtersActive(view);
  for (const group of groups) cutGroup(group, ctx, { showAll, sort: view.sort, order: calls.order });
  return { groups, total, running };
}

/** What a render placed: a card, and the earlier sessions it stands for. */
interface Placed {
  id: string;
  earlierIds?: string[];
}

/**
 * Where a render put its cards, to pass back as the next `previousOrder`: per
 * group, each card followed by the earlier sessions of its slug, then the
 * closed cards held back for "+ N older" likewise. Without them the next render
 * would take those for new cards and put them on top: a held-back card would
 * push the shown ones out, and the session a resumed card stood for would jump
 * to the top instead of coming after it.
 */
function overviewPlaces(groups: readonly { key: string; cards: readonly Placed[]; older: readonly Placed[] }[]): Map<string, string[]> {
  return new Map(groups.map((group) => [group.key, [...group.cards, ...group.older].flatMap((card) => [card.id, ...(card.earlierIds ?? [])])]));
}

export { OVERVIEW_LAYOUTS, OVERVIEW_LIMITS, buildOverviewGroups, orderCards, overviewPlaces, titleMatches };
