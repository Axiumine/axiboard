// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The split saved for the Overview's page in sight, in its prefs: read and kept here, below the dock that draws it
// (dock.ts) and the session windows that give their panes back to it (session-window/host.ts).
import type { TileNode } from '../tiles/tile-layout-model';
import { parseTileDock } from '../tiles/tile-layout-model';
import { isObject } from '../../../common/unknown-values';
import { ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope } from './overview-scope';
import { saveOverviewPrefs } from './session-overview-model';

/**
 * The dock saved for the page in sight: the page's own, or, in a project's
 * Cards (sessions-tab.js), that project's. The project prefs keep one dock per
 * project, as { projects: { id: tree } }: a session docked in one project's
 * Cards is never drawn in another's.
 */
export function overviewDockValue(): unknown {
  const prefs = ensureOverviewPrefs();
  const projectId = overviewProjectScope();
  if (!projectId) return prefs.dock;
  const projects = isObject(prefs.dock) ? prefs.dock.projects : null;
  return isObject(projects) ? (projects[projectId] ?? null) : null;
}

/** The saved dock as it can be drawn; null when nothing is docked. */
export function overviewDock(): TileNode | null {
  return parseTileDock(overviewDockValue());
}

/** The project prefs' dock with `dock` as that project's, the others' as they were: null when none is left. */
function withProjectDock(saved: unknown, projectId: string, dock: TileNode | null): { projects: Record<string, unknown> } | null {
  const held = isObject(saved) ? saved.projects : null;
  const projects: Record<string, unknown> = { ...(isObject(held) ? held : {}), [projectId]: dock };
  if (!dock) Reflect.deleteProperty(projects, projectId);
  return Object.keys(projects).length ? { projects } : null;
}

/** Keeps `tree` as the dock, with the page's other choices: none when no session is left in it. */
export function saveOverviewDock(tree: unknown): TileNode | null {
  const prefs = ensureOverviewPrefs();
  const dock = parseTileDock(tree);
  if (JSON.stringify(dock) !== JSON.stringify(overviewDockValue() ?? null)) {
    const projectId = overviewProjectScope();
    if (projectId) {
      prefs.dock = withProjectDock(prefs.dock, projectId, dock);
    } else {
      prefs.dock = dock;
    }
    saveOverviewPrefs(localStorage, prefs, overviewPrefsKey());
  }
  return dock;
}
