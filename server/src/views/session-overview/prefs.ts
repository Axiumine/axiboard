// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choices of the Session Overview, kept as the desktop keeps them: one set for every session's page, one for a
// project's Cards. What is listed, sorted and grouped is the shared view model's; here the grid, the collapsed groups,
// the search and the sessions docked beside the cards.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { OVERVIEW_LAYOUTS, OVERVIEW_LIMITS, type OverviewLayoutMode } from '@axiboard/shared/session-overview';
import { choice, defaults, normalizeView, type SessionView } from '@axiboard/shared/session-view-model';
import { parseTileDock } from '@axiboard/shared/tile-layout';
import type { TileNode } from '@axiboard/shared/tile-layout-types';
import { preference, type Preference } from '../../ui/preferences';

/** Where the search looks: titles and folders alone, or the messages too. */
export type SearchWhere = 'titles' | 'all' | 'first' | 'last';

/** Each place to search, in words. */
export const WHERE_NAMES: Readonly<Record<SearchWhere, string>> = {
  titles: 'Titles and folders only',
  all: 'Also all the messages',
  first: 'Also the first messages',
  last: 'Also the last messages',
};

const PLACES: readonly SearchWhere[] = ['titles', 'all', 'first', 'last'];

export const SEARCH_WHERE = PLACES.map((where): [SearchWhere, string] => [where, WHERE_NAMES[where]]);

export interface PagePrefs {
  readonly view: SessionView;
  readonly mode: OverviewLayoutMode;
  readonly cols: number;
  readonly rows: number;
  /** The keys of the collapsed groups. */
  readonly collapsed: readonly string[];
  readonly where: SearchWhere;
  /** How many of the first, or last, messages are searched. */
  readonly messages: number;
  /** The sessions docked beside the cards, as a tree with a leaf for the cards. */
  readonly dock: TileNode | null;
}

export const DEFAULT_PAGE: PagePrefs = { view: defaults(), mode: 'grid-fit', cols: 2, rows: 2, collapsed: [], where: 'titles', messages: 1, dock: null };

export function clamped(value: unknown, [least, most]: readonly [number, number], fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, Math.round(value))) : fallback;
}

/** Saved choices of any age or shape as ones the page can use. */
export function pagePrefs(stored: unknown): PagePrefs | undefined {
  if (!isRecord(stored)) return undefined;
  return {
    view: normalizeView(stored['view']),
    mode: choice(OVERVIEW_LAYOUTS, stored['mode'], DEFAULT_PAGE.mode),
    cols: clamped(stored['cols'], OVERVIEW_LIMITS.cols, DEFAULT_PAGE.cols),
    rows: clamped(stored['rows'], OVERVIEW_LIMITS.rows, DEFAULT_PAGE.rows),
    collapsed: isList(stored['collapsed']) ? stored['collapsed'].filter((key): key is string => typeof key === 'string') : [],
    where: choice(SEARCH_WHERE, stored['where'], DEFAULT_PAGE.where),
    messages: clamped(stored['messages'], OVERVIEW_LIMITS.n, DEFAULT_PAGE.messages),
    dock: parseTileDock(stored['dock']),
  };
}

const ALL_PAGE = preference<PagePrefs>('cards.all', DEFAULT_PAGE, pagePrefs);
const PROJECT_PAGE = preference<PagePrefs>('cards.project', DEFAULT_PAGE, pagePrefs);

/** The choices of a page: `all` for every session's, else those of the projects' Cards. */
export const prefsOf = (scope: string): Preference<PagePrefs> => (scope === 'all' ? ALL_PAGE : PROJECT_PAGE);
