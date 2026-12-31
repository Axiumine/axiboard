// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview page (overview.ts) and its parts (overview-*.ts) share: constants, the page's state, the
// table the calls between their functions go through, and what they ask of areas that import the page themselves
// (overview-outer.ts alone imports those, and fills `outer`).
import type { OverviewCalls } from './overview';
import type { OverviewOuter } from './overview-outer';
import type { OverviewSession, OverviewState, OverviewVariables, SavedScope, TerminalEntry } from './overview-types';
import { present } from '../../../common/present';

export const OV_GAP = 14; // the cards' gap, as in session-overview.css and layoutGeometry
export const OV_GROUP_GAP = 8; // between a group's header and its cards, as in session-overview.css
export const OV_REFRESH_MS = 30000; // the cards' times move on
export const OV_MIN_CARD_HEIGHT = 120;

export const OV_ICONS = {
  split: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/></svg>',
  maximize: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>',
  stop: '<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>',
  openInProject: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
};

export const OV_WORKTREE_PATH = /^(.+?)\/\.claude\/worktrees\/([^/]+)\/?$/;

// ---- State ----

// The page's choices (prefs): layout, filters, sort and groups (the Sessions tab sets
// them). The model's script comes after this one's page position, so they are
// read on DOMContentLoaded, or at first use. The page variable overviewPrefs is
// an accessor bound to this one in the tests' page names.
// The page's scope: null (every session: the Sessions tab), or { projectId } (a
// project's Sessions tab, its Cards). The prefs and the search of the scope not
// on screen wait in ovScopes.
// `ready` is set by onAppRestored: until then the Sessions tab does not open the page, so a
// start does not draw cards before the terminals are back.
// The lifecycle is made at the first open, like the prefs (the model comes after this file).
export const vars: OverviewVariables = { prefs: null, scope: null, ready: false, lifecycle: null, header: null, filters: null, stopKeys: null };

export const ovScopes: { key: string; saved: Partial<Record<string, SavedScope>>; projectId: string | null } = {
  key: 'all', // the scope overviewPrefs and the search belong to now: 'all' or 'project'
  saved: {}, // the other scope's { prefs, search, leftOut, kept, projectId }
  projectId: null, // the project the 'project' search was made in
};

export const ovState: OverviewState = {
  root: null,
  cardsEl: null,
  cards: new Map(),
  groupEls: new Map(),
  entryByContainer: new Map(),
  page: 0,
  pages: 1,
  pageOf: new Map(),
  order: [],
  previousOrder: null,
  previousGroups: undefined,
  maximized: null,
  adopted: new Set(),
  bornHere: new WeakSet(),
  newIds: new Set(),
  exit: null,
  covered: false,
  layout: null,
  results: null,
  originalShowSession: null,
  terminalsObserver: null,
  cardsObserver: null,
  resizeObserver: null,
  timer: null,
  frame: 0,
};

/** The functions the calls between them go through (overview.ts fills it): a test's world replaces one by assigning its name (testing/page-names). */
export let own: OverviewCalls;
/** What the page reads of the rest of the page, read when used (overview-outer.ts fills it). */
export let outer: OverviewOuter;

/** overview-outer.ts hands over `outer` (app/wire), overview.ts `own` as it loads: nothing calls through them before. */
export function bindOverviewOuter(page: OverviewOuter): void {
  outer = page;
}
export function bindOverviewCalls(calls: OverviewCalls): void {
  own = calls;
}

// The app's open terminals, pending starts and sessions (app/shell/state.ts), typed with the fields this page reads.
export const openTerminals = (): Map<string, TerminalEntry> => outer.openSessions;
export const pendingStarts = (): Map<string, { restored?: boolean }> => outer.pendingSessions;
export const knownSessions = (): Map<string, OverviewSession> => outer.sessionMap();

// ---- What other areas make at install, read when a function runs ----

/** The project helpers (views/projects/helpers-island.ts), read when called: a test's world has some of them only. */
export const helpers = (): ReturnType<OverviewOuter['projectHelpers']> => outer.projectHelpers();
export const someHelpers = (): Partial<ReturnType<OverviewOuter['projectHelpers']>> => outer.projectHelpers();
export const sessionTitle = (session: OverviewSession): string => helpers().sessionTitle(session);
/** Whether the element can take the focus back (a card's terminal or a closed card). */
export const isFocusable = (element: Element | null): element is HTMLElement => !!element && 'focus' in element;
/** A part of a card or a group that this module drew. */
export const part = (root: Element, selector: string): HTMLElement => present(root.querySelector<HTMLElement>(selector), selector);
/** The panel's part of what the page does (panel.ts), read when used: a page without the panel has none of it (the dock's goldens). */
export const panel = (): Partial<ReturnType<OverviewOuter['overviewPanel']>> => outer.overviewPanel();
export const currentLaunchIndex = (): ReturnType<ReturnType<OverviewOuter['projectHelpers']>['currentLaunchIndex']> => helpers().currentLaunchIndex();
