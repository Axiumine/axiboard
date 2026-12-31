// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the Session Overview page (overview.ts) and its parts (overview-*.ts).
import type { ViewSession } from '../../../../shared/src/session-view-model';
import type { MenuItem } from '../../ui/menu-model';
import type { ShowSessionFn, TerminalEntry as SessionTerminal } from '../../terminal/terminal-manager';
import type { PSession } from '../projects/types';
import type { OverviewCard, OverviewGroup, OverviewLifecycle, OverviewPrefs } from './session-overview-model';

/** A session as the page knows it (the fields it reads). */
export type OverviewSession = PSession & ViewSession & { slug?: string | null };

/** A row of a card's menu: `splitItem` is one of the Session tab's splits, which the page leaves out. */
export type OverviewMenuItem = MenuItem & { splitItem?: boolean };

/** An openSessions entry: the session's terminal. */
export type TerminalEntry = SessionTerminal & { session: OverviewSession };

/** The "+ N older" card a group that holds some closed ones back ends with (session-overview-closed.js draws it). */
export interface OlderCard {
  kind: 'older';
  groupKey: string;
  count: number;
  id?: undefined;
  live?: undefined;
}
export type DrawnCard = OverviewCard<OverviewSession> | OlderCard;
export type DrawnGroup = Omit<OverviewGroup<OverviewSession>, 'cards'> & { cards: DrawnCard[] };
/** A group as shown on the page: its cards on this page, or collapsed (its header only). */
export interface ShownGroup {
  group: DrawnGroup;
  cards: DrawnCard[];
  collapsed: boolean;
}
/** What the last render drew, for the layout pass. */
export interface DrawnLayout {
  shown: ShownGroup[];
  grouped: boolean;
  carousels: boolean;
  paged: boolean;
}
export interface OverviewResults {
  total: number;
  runningIds: string[];
}

/** The page's own state, read and written by the closed cards, the hand tool, the panel and the dock too. */
export interface OverviewState {
  root: HTMLElement | null; // #session-overview while open
  cardsEl: HTMLElement | null; // .ov-cards
  cards: Map<TerminalEntry, HTMLElement>; // terminal entry -> its card (an entry outlives a re-keyed id)
  groupEls: Map<string, HTMLElement>; // group key -> .ov-group
  entryByContainer: Map<Element, TerminalEntry>; // terminal container -> entry, for the resize observer
  page: number;
  pages: number;
  pageOf: Map<string, number>; // card id -> its page, from the last render
  order: string[]; // the drawn cards' ids, in order, every page
  previousOrder: Map<string, string[]> | null; // group key -> card ids of the last render (the model keeps places)
  previousGroups: string[] | undefined; // the group keys of the last render
  maximized: TerminalEntry | null; // the entry whose card fills the page
  adopted: Set<string>; // ids whose next showSession focuses them here (overviewAdopt)
  bornHere: WeakSet<TerminalEntry>; // entries whose terminal was made while the page was open
  newIds: Set<string>; // sessions launched while the page is open, until the render that puts them on top
  exit: { id: string; shown: boolean } | null; // while openSessionNormally opens the Projects tab
  covered: boolean; // another page closed this one on the Sessions tab (reopenCoveredOverview)
  layout: DrawnLayout | null; // what the last render drew, for the layout pass
  results: OverviewResults | null; // what the last render counted, for the search's results bar (overviewLastResults)
  originalShowSession: ShowSessionFn | null;
  terminalsObserver: MutationObserver | null;
  cardsObserver: MutationObserver | null;
  resizeObserver: ResizeObserver | null;
  timer: ReturnType<typeof setInterval> | null;
  frame: number;
}

/** The scope of the page: every session's (null), or a project's. */
export interface OverviewScope {
  projectId: string | null;
}

export interface SavedScope {
  prefs?: OverviewPrefs | null;
  search?: OverviewSearch | null;
  leftOut?: string[];
  kept?: string[];
}
/** The search on the page (panel.ts): the query and the ids it found. */
export interface OverviewSearch {
  query: string;
  ids: Set<string>;
}

/** The page's variables that change: its choices, its scope and what it made while open. */
export interface OverviewVariables {
  prefs: OverviewPrefs | null;
  scope: OverviewScope | null;
  ready: boolean;
  lifecycle: OverviewLifecycle | null;
  /** The page's `.ov-header`, the element OverviewHeaderBar is rendered into, while the page is open. */
  header: HTMLElement | null;
  /** The page's `.ov-filterbar`, the panel's host, while every session's page is open. */
  filters: HTMLElement | null;
  /** Stops the page's key listener (on this window and the sidebar's), while the page is open. */
  stopKeys: (() => void) | null;
}
