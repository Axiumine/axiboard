// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's model: the saved choices (and their one-time
// migration from the old Sessions tab choices), which sessions become cards
// and how they are grouped and ordered, the grid geometry and the page's
// open/close lifecycle. Pure functions with no DOM; storage and the live
// probes are passed in. What each filter, sort and grouping does is the shared
// model's (session-view-model.js, from shared); here are the page's
// own rules over it: cards that keep their places, one card per slug, "+ N
// older". Builds on session-view-model.js and session-list.ts
// (orderRenderItems, truncateRenderItems).
//
// This was the classic script session-overview-model.js (R18a). It imports
// SessionViewModel (shared) and session-list.ts (loadSessionListPrefs,
// orderRenderItems, truncateRenderItems). The constants made from
// SessionViewModel (OVERVIEW_CLIS, OVERVIEW_SORTS, OVERVIEW_DEFAULTS...) are
// page globals that are made the first time they are read (only in the tests'
// worlds: testing/page-names/views/overview/session-overview-model.ts). A call
// to one of its own published functions goes through `own`, so a test's world can
// replace it, as the classic script's page global could.
import { maybe } from '../../../common/maybe';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import type { Cli, GroupBy, ListContext, Period, SessionCard, SessionFilters, SessionGroup, SessionView, ViewSession } from '../../../../shared/src/session-view-model';
import { loadSessionListPrefs, orderRenderItems } from '../sidebar/session-list';
import { cutGroup, listedCards, oneCardPerSlug, orderedGroups, viewHere } from './build-overview-steps';
import { fieldsIn, isList, keysOf } from '../../../common/unknown-values';

export interface OverviewStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type OverviewLayoutMode = 'grid-fit' | 'grid-down' | 'grid-across' | 'rows' | 'columns';
export type OverviewGroupDisplay = 'sections' | 'carousels';

export interface OverviewLayout {
  mode: OverviewLayoutMode;
  cols: number;
  rows: number;
  cardWidth: number;
  cardHeight: number;
}

/** The saved choices: what the shared model lists, how the page draws it, the search and the dock. */
export type OverviewPrefs = Omit<SessionView, 'group'> & {
  group: { by: GroupBy; display: OverviewGroupDisplay; axis: 'across' | 'down'; fit: boolean; collapsed: string[] };
  layout: OverviewLayout;
  search: { inMessages: boolean; which: 'first' | 'last' | 'all'; n: number };
  /** The dock's layout tree; passes as it is (views/tiles parses it). */
  dock: unknown;
};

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

export interface OverviewGeometry {
  cols: number;
  rows: number;
  perPage: number;
  pages: number;
  cardWidth: number;
  cardHeight: number;
}

export const OVERVIEW_PREFS_KEY = 'overview.prefs.v1';
// A project's Sessions tab shows its sessions as cards with choices of its own, the same for every project.
export const OVERVIEW_PROJECT_PREFS_KEY = 'overview.prefs.project.v1';
export const OVERVIEW_LAYOUTS: [OverviewLayoutMode, string][] = [
  ['grid-fit', 'Grid (fit)'],
  ['grid-down', 'Grid, scroll down'],
  ['grid-across', 'Grid, scroll across'],
  ['rows', 'Rows'],
  ['columns', 'Columns'],
];
export const OVERVIEW_LIMITS = {
  cols: [1, 8],
  rows: [1, 6],
  cardWidth: [320, 1600],
  cardHeight: [200, 1200],
  n: [1, 20],
} satisfies Record<string, [number, number]>;
export const OVERVIEW_DAY_MS = 86400000;

// The constants made from the shared model: each is made when first read (the
// classic script made them when it loaded, after session-view-model.js; a
// test's world publishes the page globals before then), then kept.
const lazyConstants = {
  OVERVIEW_CLIS: () => SessionViewModel.CLIS,
  OVERVIEW_CLI_LABELS: () => SessionViewModel.CLI_LABELS,
  OVERVIEW_SORTS: () => SessionViewModel.SORTS,
  OVERVIEW_GROUPS: () => SessionViewModel.GROUPS,
  OVERVIEW_PERIODS: () => SessionViewModel.PERIODS,
  OVERVIEW_PERIOD_BUCKETS: () => SessionViewModel.PERIOD_BUCKETS,
  OVERVIEW_STATUS_BUCKETS: () => SessionViewModel.STATUS_BUCKETS,
  OVERVIEW_DEFAULTS: (): OverviewPrefs => ({
    ...SessionViewModel.defaults(),
    group: { by: 'none', display: 'sections', axis: 'across', fit: false, collapsed: [] },
    layout: { mode: 'grid-fit', cols: 2, rows: 2, cardWidth: 560, cardHeight: 450 },
    search: { inMessages: false, which: 'first', n: 1 },
    dock: null,
  }),
  // The key of the one group of "Group by none".
  OVERVIEW_ALL_KEY: () => SessionViewModel.ALL_KEY,
};
type LazyName = keyof typeof lazyConstants;
type LazyValue<N extends LazyName> = ReturnType<(typeof lazyConstants)[N]>;

const lazyValues = new Map<LazyName, unknown>();

/** The constant `name` (made from SessionViewModel the first time it is asked for). */
function constant<N extends LazyName>(name: N): LazyValue<N>;
function constant(name: LazyName): unknown {
  if (!lazyValues.has(name)) lazyValues.set(name, lazyConstants[name]());
  return lazyValues.get(name);
}

/** The constants made from SessionViewModel when first read, by name (OVERVIEW_CLIS, OVERVIEW_SORTS...). */
export const overviewLazyNames: LazyName[] = keysOf(lazyConstants);

/** The constant `name` (made when first asked for), for the tests' page names. */
export const overviewConstant = constant;

/** The module's own functions, called through `own` (a test's world replaces one by assigning its name). */
interface PageFunctions {
  overviewDefaults: typeof overviewDefaults;
  overviewClamp: typeof overviewClamp;
  normalizeOverviewPrefs: typeof normalizeOverviewPrefs;
  overviewFiltersActive: typeof overviewFiltersActive;
  orderCards: typeof orderCards;
}
const own: PageFunctions = { overviewDefaults, overviewClamp, normalizeOverviewPrefs, overviewFiltersActive, orderCards };

/** A copy of `value` as JSON keeps it: of its type where it holds only what JSON does. */
function jsonCopy<T>(value: T): T;
function jsonCopy(value: unknown): unknown {
  const copy: unknown = JSON.parse(JSON.stringify(value));
  return copy;
}

export function overviewDefaults(): OverviewPrefs {
  return jsonCopy(constant('OVERVIEW_DEFAULTS'));
}

// ---- Prefs ----

export function overviewClamp(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Saved prefs of any age or shape, as prefs this model can use: unknown values go back to the default, numbers are clamped. `dock` passes as it is. */
export function normalizeOverviewPrefs(raw: unknown): OverviewPrefs {
  const d = own.overviewDefaults();
  const r = fieldsIn(raw);
  const g = fieldsIn(r.group);
  const l = fieldsIn(r.layout);
  const se = fieldsIn(r.search);
  const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
  const clamp = own.overviewClamp;
  // What the page lists, in which order and groups.
  const view = SessionViewModel.normalizeView(r);
  return {
    includeClosed: view.includeClosed,
    showArchived: view.showArchived,
    filters: view.filters,
    sort: view.sort,
    // And how it draws them.
    group: {
      by: view.group.by,
      display: g.display === 'sections' || g.display === 'carousels' ? g.display : d.group.display,
      axis: g.axis === 'across' || g.axis === 'down' ? g.axis : d.group.axis,
      fit: bool(g.fit, d.group.fit),
      collapsed: isList(g.collapsed) ? g.collapsed.filter((key): key is string => typeof key === 'string') : [],
    },
    layout: {
      mode: SessionViewModel.choice(OVERVIEW_LAYOUTS, l.mode, d.layout.mode),
      cols: clamp(l.cols, OVERVIEW_LIMITS.cols, d.layout.cols),
      rows: clamp(l.rows, OVERVIEW_LIMITS.rows, d.layout.rows),
      cardWidth: clamp(l.cardWidth, OVERVIEW_LIMITS.cardWidth, d.layout.cardWidth),
      cardHeight: clamp(l.cardHeight, OVERVIEW_LIMITS.cardHeight, d.layout.cardHeight),
    },
    search: {
      inMessages: bool(se.inMessages, d.search.inMessages),
      which: se.which === 'first' || se.which === 'last' || se.which === 'all' ? se.which : d.search.which,
      n: clamp(se.n, OVERVIEW_LIMITS.n, d.search.n),
    },
    dock: r.dock === undefined ? null : r.dock,
  };
}

/** The choices of the old Sessions tab, as the overview's prefs. */
function sessionsTabPrefs(storage: OverviewStorage): OverviewPrefs {
  const old = loadSessionListPrefs(storage);
  return own.normalizeOverviewPrefs({
    filters: { status: old.status, pinned: old.pinned },
    sort: { by: old.order === 'priority' ? 'priority' : 'activity' },
    group: { by: old.groupByFolders ? 'folder' : 'none' },
  });
}

/**
 * The prefs saved in `storage` under `key`; without any yet, the old Sessions
 * tab choices carried over (the page's own key) or the defaults (a project's);
 * defaults when it throws or holds junk. A project's prefs lose a project
 * filter or grouping saved in them (SessionViewModel.scopeView).
 */
export function loadOverviewPrefs(storage: OverviewStorage, key: string = OVERVIEW_PREFS_KEY): OverviewPrefs {
  let saved: string | null | undefined;
  try {
    saved = storage.getItem(key);
  } catch {
    return own.overviewDefaults();
  }
  // Null, or nothing at all from a storage that stands in.
  if (saved == null) return key === OVERVIEW_PREFS_KEY ? sessionsTabPrefs(storage) : own.overviewDefaults();
  let prefs: OverviewPrefs;
  try {
    prefs = own.normalizeOverviewPrefs(JSON.parse(saved));
  } catch {
    return own.overviewDefaults();
  }
  return SessionViewModel.scopeView(prefs, { inProject: key === OVERVIEW_PROJECT_PREFS_KEY });
}

export function saveOverviewPrefs(storage: OverviewStorage, prefs: unknown, key: string = OVERVIEW_PREFS_KEY): void {
  try {
    storage.setItem(key, JSON.stringify(own.normalizeOverviewPrefs(prefs)));
  } catch {
    // A storage that is full or not allowed: the prefs are not kept.
  }
}

/** Whether a status, pinned, CLI, period or place filter is set (and so hides some sessions). Sort and group never do. */
export function overviewFiltersActive(prefs: { filters: SessionFilters }): boolean {
  return SessionViewModel.filtersActive(prefs.filters);
}

// ---- Periods and live state ----

export function periodOf(time: number, now: number): string {
  return SessionViewModel.periodOf(time, now);
}

export function passesPeriod(time: number, period: Period, now: number): boolean {
  return SessionViewModel.passesPeriod(time, period, now);
}

export function liveStateOf(id: string, probes: Parameters<typeof SessionViewModel.liveStateOf>[1]): ReturnType<typeof SessionViewModel.liveStateOf> {
  return SessionViewModel.liveStateOf(id, probes);
}

export function overviewCliOf(session: ViewSession): Cli {
  return SessionViewModel.cliOf(session);
}

// ---- Cards ----

/**
 * Put cards in order. With `resort`, or no earlier order (`previousIds`), by
 * `sort` ({ by, dir }, SessionViewModel.sortCards). Else the cards keep their
 * places and new live ones go on top, newest first, as orderRenderItems puts
 * rows; closed ones not placed before (they came in on their own) go after
 * them, in the sort's order: they are not new sessions.
 */
export function orderCards<C extends OverviewCard>(cards: C[], { sort, resort, previousIds }: { sort: SessionView['sort']; resort?: boolean; previousIds?: string[] | null }): C[] {
  if (!cards.length || resort || !previousIds) return SessionViewModel.sortCards(cards, sort);
  const known = new Set(previousIds);
  const items = cards.map((card) => ({ sortTime: card.sortTime, pinned: card.pinned, running: card.running, element: { id: card.id }, card }));
  const placed = items.filter((item) => item.card.live || known.has(item.card.id));
  const broughtIn = cards.filter((card) => !card.live && !known.has(card.id));
  return [...orderRenderItems(placed, { order: 'recent', previousIds }).map((item) => item.card), ...SessionViewModel.sortCards(broughtIn, sort)];
}

/**
 * The cards the overview shows, in groups. `sessions` are all the sessions
 * known (a project's, on its Cards); `ctx` says which are open, what state
 * they are in, what the page has set aside and, with `inProject`, that it is a
 * project's (overviewContext). `total` and `running` count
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
export function buildOverview<S extends ViewSession & { slug?: string | null }>(sessions: S[], prefs: OverviewPrefs, ctx: OverviewContext<S>): OverviewResult<S> {
  const view = viewHere(sessions, prefs, ctx);
  const cards = listedCards(sessions, view, ctx);
  const total = cards.length;
  const running = cards.filter((card) => card.running).length;
  const groups = orderedGroups(oneCardPerSlug(cards), view, ctx);
  const showAll = !!ctx.searchIds || own.overviewFiltersActive(view);
  for (const group of groups) cutGroup(group, ctx, { showAll, sort: view.sort, order: own.orderCards });
  return { groups, total, running };
}

/**
 * Where a render put its cards, to pass back as the next `previousOrder`: per
 * group, each card followed by the earlier sessions of its slug, then the
 * closed cards held back for "+ N older" likewise. Without them the next render
 * would take those for new cards and put them on top: a held-back card would
 * push the shown ones out, and the session a resumed card stood for would jump
 * to the top instead of coming after it.
 */
export function overviewPlaces(groups: OverviewGroup[]): Map<string, string[]> {
  return new Map(groups.map((group) => [group.key, [...group.cards, ...group.older].flatMap((card) => [card.id, ...(maybe(card.earlierIds) || [])])]));
}

// ---- Geometry ----

/**
 * The grid of a layout in a space: columns and rows, the card size, and how many
 * cards a page holds. Only `grid-fit` pages (a screenful of cols x rows); the
 * others scroll, so they are one page. Sizes are whole pixels.
 */
export function layoutGeometry(layout: OverviewLayout, { width, height, count, gap = 14 }: { width: number; height: number; count: number; gap?: number }): OverviewGeometry {
  const across = (n: number): number => Math.floor((width - gap * (n - 1)) / n);
  const down = (n: number): number => Math.floor((height - gap * (n - 1)) / n);
  const all = Math.max(count, 1);
  switch (layout.mode) {
    case 'grid-down':
      return { cols: layout.cols, rows: Math.ceil(all / layout.cols), perPage: all, pages: 1, cardWidth: across(layout.cols), cardHeight: layout.cardHeight };
    case 'grid-across':
      return { cols: Math.ceil(all / layout.rows), rows: layout.rows, perPage: all, pages: 1, cardWidth: layout.cardWidth, cardHeight: down(layout.rows) };
    case 'rows':
      return { cols: 1, rows: all, perPage: all, pages: 1, cardWidth: width, cardHeight: layout.cardHeight };
    case 'columns':
      return { cols: all, rows: 1, perPage: all, pages: 1, cardWidth: layout.cardWidth, cardHeight: height };
    default: {
      const perPage = layout.cols * layout.rows;
      return { cols: layout.cols, rows: layout.rows, perPage, pages: Math.max(1, Math.ceil(count / perPage)), cardWidth: across(layout.cols), cardHeight: down(layout.rows) };
    }
  }
}

/** The cards of page `page` (counted from 0) when each page holds `perPage`. */
export function pageSlice<T>(items: T[], pageNumber: number, perPage: number): T[] {
  const start = Math.max(0, pageNumber) * perPage;
  return items.slice(start, start + perPage);
}

// ---- Lifecycle ----

export interface OverviewLifecycle {
  open(): void;
  close(reason?: unknown): void;
  isOpen(): boolean;
}

/**
 * Whether the overview page is on screen. `open` mounts it. `close(reason)`
 * unmounts it once; it is ignored when already closed and while mounting, since
 * mounting itself can switch tabs and ask for a close that must not take effect.
 */
export function createOverviewLifecycle({ mount, unmount }: { mount: () => void; unmount: (reason?: unknown) => void }): OverviewLifecycle {
  let open = false;
  let opening = false;
  return {
    open() {
      open = true;
      opening = true;
      try {
        mount();
      } finally {
        opening = false;
      }
    },
    close(reason) {
      if (opening || !open) return;
      open = false;
      unmount(reason);
    },
    isOpen: () => open,
  };
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** The functions and plain constants the classic script declared (the others are the lazy constants). */
const published = {
  OVERVIEW_PREFS_KEY,
  OVERVIEW_PROJECT_PREFS_KEY,
  OVERVIEW_LAYOUTS,
  OVERVIEW_LIMITS,
  OVERVIEW_DAY_MS,
  overviewDefaults,
  overviewClamp,
  normalizeOverviewPrefs,
  loadOverviewPrefs,
  saveOverviewPrefs,
  overviewFiltersActive,
  periodOf,
  passesPeriod,
  liveStateOf,
  overviewCliOf,
  orderCards,
  buildOverview,
  overviewPlaces,
  layoutGeometry,
  pageSlice,
  createOverviewLifecycle,
};

/** What the tests' page names publish: the names the classic script declared, and the table the calls between them go through. */
export const overviewModelPage = { published, calls: own };
