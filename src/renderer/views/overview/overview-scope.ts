// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's choices and scope (overview.ts).
//
// A project's Sessions tab opens the same page for its own sessions (Cards,
// sessions-tab.js): openSessionOverview({ projectId }). Then the page is drawn in
// #terminal-area under the project's header and the tab's bar, which stay; only
// the project's sessions are on it, with choices of their own
// (overview.prefs.project.v1, the same for every project, Place left out), and
// its search is its own. A session shown from elsewhere goes to its card when it
// has one here, and otherwise the tab goes back to its Split (leaveProjectCards).
// The page's own scope comes back whenever it closes.
import { isObject, isRecord } from '../../../common/unknown-values';
import type { OverviewPrefs } from './session-overview-model';
import { outer, ovScopes, ovState, own, panel, vars } from './overview-state';
import type { OverviewScope, SavedScope } from './overview-types';

export function ensureOverviewPrefs(): OverviewPrefs {
  vars.prefs ||= outer.loadOverviewPrefs(localStorage, own.overviewPrefsKey());
  return vars.prefs;
}

/** Where the prefs of the scope on screen are kept. */
export function overviewPrefsKey(): string {
  return vars.scope ? outer.OVERVIEW_PROJECT_PREFS_KEY : outer.OVERVIEW_PREFS_KEY;
}

/** The project the page is limited to (a project's Sessions tab), or null. */
export function overviewProjectScope(): string | null {
  return vars.scope ? vars.scope.projectId : null;
}

/** The panel's search state (panel.ts): what it left out and kept; a page without the panel keeps none. */
function searchSets(): { leftOut: Set<string>; kept: Set<string> } | null {
  const { overviewLeftOut, overviewSearchKept } = panel();
  return overviewLeftOut && overviewSearchKept ? { leftOut: overviewLeftOut, kept: overviewSearchKept } : null;
}

/** The scope on screen waits in ovScopes, and `key`'s takes its place. */
function swapScope(key: string): void {
  const sets = searchSets();
  ovScopes.saved[ovScopes.key] = {
    prefs: vars.prefs,
    search: sets ? outer.getOverviewSearch() ?? null : null,
    leftOut: sets ? [...sets.leftOut] : [],
    kept: sets ? [...sets.kept] : [],
  };
  const next: SavedScope = ovScopes.saved[key] ?? {};
  ovScopes.key = key;
  vars.prefs = next.prefs || null;
  if (sets) restoreSearch(sets, next);
}

/** The search that waited, with what it left out and kept. */
function restoreSearch(sets: { leftOut: Set<string>; kept: Set<string> }, saved: SavedScope): void {
  outer.setOverviewSearch(saved.search || null);
  sets.leftOut.clear();
  sets.kept.clear();
  for (const id of saved.leftOut || []) sets.leftOut.add(id);
  for (const id of saved.kept || []) sets.kept.add(id);
}

/** Places kept for other cards mean nothing: from the first page, with none. */
function forgetPlaces(): void {
  ovState.page = 0;
  ovState.previousOrder = null;
  ovState.previousGroups = undefined;
}

/** The 'project' scope is `projectId`'s now: another project's search does not follow. */
function changeProject(projectId: string | null): void {
  const sets = searchSets();
  if (ovScopes.projectId !== null && sets) restoreSearch(sets, {});
  ovScopes.projectId = projectId;
  forgetPlaces();
}

/**
 * The page shows `scope` from now on: its prefs, and its search with what it
 * left out and kept, take the place of the other scope's, which wait. A
 * project's search does not follow the tab to another project.
 */
export function setOverviewScope(scope: OverviewScope | null): void {
  const key = scope ? 'project' : 'all';
  const projectId = scope ? scope.projectId : null;
  vars.scope = scope ? { projectId } : null;
  if (key !== ovScopes.key) {
    swapScope(key);
    // Places kept for the other scope's cards mean nothing here.
    forgetPlaces();
  }
  if (key === 'project' && ovScopes.projectId !== projectId) changeProject(projectId);
  own.ensureOverviewPrefs();
}

/** Prefs with a patch over them, one level deep (`dock` is a tree and is replaced whole). */
export function mergeOverviewPrefs(prefs: OverviewPrefs, patch?: Record<string, unknown> | null): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...prefs };
  const current: Record<string, unknown> = { ...prefs };
  for (const [key, value] of Object.entries(patch || {})) {
    const held = current[key];
    merged[key] = key !== 'dock' && isRecord(value) && isObject(held) ? { ...held, ...value } : value;
  }
  return merged;
}

/** Whether a change of choices puts the cards in the new order: a filter, a sort, a grouping, or closed or archived sessions switched on. */
export function resorts(patch: Record<string, unknown> | null | undefined, before: OverviewPrefs, next: OverviewPrefs): boolean {
  if (!patch) return false;
  const switchedOn = (key: 'includeClosed' | 'showArchived'): boolean => next[key] && !before[key];
  return 'filters' in patch || 'sort' in patch || next.group.by !== before.group.by || switchedOn('includeClosed') || switchedOn('showArchived');
}
