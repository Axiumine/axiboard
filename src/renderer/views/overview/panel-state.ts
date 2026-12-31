// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview's panel (panel.ts) and its parts (panel-*.ts) share: the panel's and the search's state, the
// table the calls between their functions go through, and what they ask of areas that import the panel themselves.
import type { TaskProject } from '../task-runner/model';
import type { OverviewSession } from './overview';
import type { PanelCalls, PanelOuter } from './panel';

/** A place the sessions are filtered to. */
export type OverviewPlace = { kind: 'folder'; path: string } | { kind: 'project'; id: string } | null;
export interface OverviewPrefs {
  search: { inMessages: boolean; which: string; n: number };
  includeClosed?: boolean;
  showArchived: boolean;
  filters: { status: string; pinned: string; clis: string[]; period: string; place: OverviewPlace; agent?: string };
  sort: { by: string; dir: string };
  group: { by: string; display: string; axis: string; fit: boolean };
  layout: { mode: string; cols: number; rows: number; cardWidth: number; cardHeight: number };
  [key: string]: unknown;
}
/** What the page's last render counted (session-overview.js). */
export interface OverviewResults {
  total: number;
  runningIds: string[];
}
export interface FolderInfo {
  key: string;
  label: string;
}
export type CachedFolder = TaskProject & { folder?: string; sessions?: OverviewSession[]; [key: string]: unknown };

export const OVP_SEARCH_DEBOUNCE_MS = 200;
// As the message index (a trigram): shorter queries find nothing in messages.
export const OVP_MESSAGE_SEARCH_MIN = 3;
// The "+ New session" menu: the projects and the recent folders it lists.
export const OVP_MENU_PROJECTS = 12;
export const OVP_MENU_FOLDERS = 6;

/** The search on the page: the query and the ids it found. */
export interface OverviewSearch {
  query: string;
  ids: Set<string>;
}

// The search on the page: { query, ids: Set of session ids }, or null. The page
// variable overviewSearch (the tests' page names make it an accessor
// bound to this one: session-overview.js assigned it when the scope changes).
export const search: { current: OverviewSearch | null } = { current: null };
// Sessions left out of this search; a new query starts with none.
export const overviewLeftOut = new Set<string>();
// Sessions started from the page during this search: results whatever they are called. A new query starts with none.
export const overviewSearchKept = new Set<string>();

export interface PanelState {
  /** #overview-panel once built (or the project popover it is drawn in). */
  el: HTMLElement | null;
  /** The search field's debounce. */
  timer: ReturnType<typeof setTimeout> | 0;
  /** The latest search: one finishing after it is dropped. */
  seq: number;
  /** The switched-on CLIs' ids, once main has said (getHarnesses). */
  clis: string[] | null;
  /** The lists the controls offer as drawn, to draw them again only when they change. */
  listsKey: string;
  /** Slider moves, drawn once a frame. */
  frame: number;
  sliders: Record<string, number>;
  /** The bar's popover the panel is drawn in (showOverviewPanelIn), or null. */
  popover: HTMLElement | null;
}
export const ovPanel: PanelState = {
  el: null,
  timer: 0,
  seq: 0,
  clis: null,
  listsKey: '',
  frame: 0,
  sliders: {},
  popover: null,
};

/** The functions the calls between them go through (panel.ts fills it): a test's world replaces one by assigning its name (testing/page-names). */
export let own: PanelCalls;
/** What panel.ts imports from the rest of the page, read when used (panel.ts fills it). */
export let outer: PanelOuter;

/** panel.ts hands over `outer`, and then `own`, as it loads: nothing calls through them before. */
export function bindPanelOuter(page: PanelOuter): void {
  outer = page;
}
export function bindPanelCalls(calls: PanelCalls): void {
  own = calls;
}
