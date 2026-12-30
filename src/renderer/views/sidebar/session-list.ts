// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab lists, and in which order: the status, pinned and
// order combos, the "Group by folders" box, and the flat list. Pure functions
// over session lists and render items, so the rules can be tested without a
// window. The sessions/ folder draws the rows; the shell holds the choices (app/shell/sidebar-controls.ts). The filters
// themselves are the shared ones (shared/src/session-view-model.ts, imported).
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import type * as SessionViewModelType from '../../../../shared/src/session-view-model';
import type { SidebarFolder, SidebarSession } from './types';
import { timeOf } from '../../ui/utils';
import { present } from '../../../common/present';

/** The status combo's choices ([value, label]); made from SessionViewModel when asked for. */
export const sessionStatusFilters = (): SessionViewModelType.Choices<SessionViewModelType.StatusFilter> => SessionViewModel.STATUS_FILTERS;
/** The pinned combo's choices ([value, label]); made from SessionViewModel when asked for. */
export const sessionPinFilters = (): SessionViewModelType.Choices<SessionViewModelType.PinFilter> => SessionViewModel.PIN_FILTERS;

export const SESSION_ORDERS: [string, string][] = [
  ['recent', 'Most recent first'],
  ['priority', 'Running & pinned first'],
];

export interface SessionListPrefs {
  status: string;
  pinned: string;
  order: string;
  groupByFolders: boolean;
}

export const SESSION_LIST_DEFAULTS: SessionListPrefs = { status: 'all', pinned: 'all', order: 'recent', groupByFolders: false };
// The order key of the one flat list, in place of a folder's path.
export const FLAT_SESSIONS_KEY = '__flat__';
export const SESSION_LIST_STORAGE_KEYS = {
  status: 'sessions.status',
  pinned: 'sessions.pinned',
  order: 'sessions.order',
  groupByFolders: 'sessions.groupByFolders',
};

/** The values made from SessionViewModel when first read (SESSION_STATUS_FILTERS, SESSION_PIN_FILTERS: page globals in the tests' worlds, testing/page-names/views/sidebar/session-list.ts). */
export const sessionListLazyConstants = {
  SESSION_STATUS_FILTERS: sessionStatusFilters,
  SESSION_PIN_FILTERS: sessionPinFilters,
};

type ChoiceKind = 'status' | 'pinned' | 'order';

export function sessionListChoices(kind: string): readonly (readonly [string, string])[] {
  const choices: Record<ChoiceKind, () => readonly (readonly [string, string])[]> = {
    status: sessionStatusFilters,
    pinned: sessionPinFilters,
    order: () => SESSION_ORDERS,
  };
  const found = Object.entries(choices).find(([name]) => name === kind);
  return found ? found[1]() : [];
}

/** A saved choice, or the default when it is missing or no longer offered. */
export function validSessionListChoice(kind: ChoiceKind, value: string | null): string {
  return sessionListChoices(kind).find(([v]) => v === value)?.[0] ?? SESSION_LIST_DEFAULTS[kind];
}

interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The four choices as saved in `storage` (localStorage); defaults when it throws or is empty. */
export function loadSessionListPrefs(storage: PrefsStorage): SessionListPrefs {
  const read = (key: string): string | null => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };
  return {
    status: validSessionListChoice('status', read(SESSION_LIST_STORAGE_KEYS.status)),
    pinned: validSessionListChoice('pinned', read(SESSION_LIST_STORAGE_KEYS.pinned)),
    order: validSessionListChoice('order', read(SESSION_LIST_STORAGE_KEYS.order)),
    groupByFolders: read(SESSION_LIST_STORAGE_KEYS.groupByFolders) === '1',
  };
}

export function saveSessionListPrefs(storage: PrefsStorage, prefs: SessionListPrefs): void {
  try {
    storage.setItem(SESSION_LIST_STORAGE_KEYS.status, prefs.status);
    storage.setItem(SESSION_LIST_STORAGE_KEYS.pinned, prefs.pinned);
    storage.setItem(SESSION_LIST_STORAGE_KEYS.order, prefs.order);
    storage.setItem(SESSION_LIST_STORAGE_KEYS.groupByFolders, prefs.groupByFolders ? '1' : '0');
  } catch {
    /* storage that throws changes nothing */
  }
}

/** Whether a status or pinned filter hides some sessions. Order and grouping never do. */
export function sessionFiltersActive(prefs: SessionListPrefs): boolean {
  return prefs.status !== 'all' || prefs.pinned !== 'all';
}

/** What the filters ask of the page: whether a session is running, whether it needs input. */
export interface SessionProbes {
  isRunning(id: string): boolean;
  needsInput(id: string): boolean;
}

/** The status and pinned choices of the prefs, which the view model takes as its own unions (the overload says so). */
function filtersOf(prefs: SessionListPrefs): { status: SessionViewModelType.StatusFilter; pinned: SessionViewModelType.PinFilter };
function filtersOf(prefs: SessionListPrefs): object {
  return prefs;
}

/** The sessions that pass the status and pinned combos. `isRunning` and `needsInput` take a session id. */
export function filterSessionsByPrefs(sessions: SidebarSession[], prefs: SessionListPrefs, probes: SessionProbes): SidebarSession[] {
  return sessions.filter((s) => SessionViewModel.passesStatusAndPin(s, filtersOf(prefs), probes));
}

/** A sort of sessions or render items: `recent` is the time alone, `priority` puts running and pinned first. */
export function compareByOrder<T>(order: string, priorityOf: (item: T) => number, timeOf: (item: T) => number): (a: T, b: T) => number {
  return (a, b) => {
    if (order === 'priority') {
      const diff = priorityOf(b) - priorityOf(a);
      if (diff) return diff;
    }
    return timeOf(b) - timeOf(a);
  };
}

export function sortSessionsByOrder(sessions: SidebarSession[], order: string, isRunning: (id: string) => boolean): SidebarSession[] {
  return [...sessions].sort(
    compareByOrder<SidebarSession>(
      order,
      (s) => SessionViewModel.priority(!!s.starred, isRunning(s.sessionId)),
      (s) => timeOf(s.modified).getTime(),
    ),
  );
}

/** A row of the list as the ordering and the truncation see it. */
export interface RenderItem<E extends { id: string } = { id: string }> {
  sortTime: number;
  pinned: boolean;
  running: boolean;
  element: E;
}

/**
 * Put render items ({ sortTime, pinned, running, element: { id } }) in order.
 * With `resort`, or no earlier order for this list, by the chosen order. Else
 * rows keep the places they had (`previousIds`) so nothing jumps while you
 * work, and new rows go on top.
 */
export function orderRenderItems<T extends RenderItem>(items: T[], { order, resort, previousIds }: { order: string; resort?: boolean | undefined; previousIds?: string[] | null | undefined }): T[] {
  if (resort || !previousIds) {
    return [...items].sort(
      compareByOrder<T>(
        order,
        (i) => SessionViewModel.priority(i.pinned, i.running),
        (i) => i.sortTime,
      ),
    );
  }
  const orderIndex = new Map(previousIds.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const aPos = orderIndex.get(a.element.id);
    const bPos = orderIndex.get(b.element.id);
    if (aPos !== undefined && bPos !== undefined) return aPos - bPos;
    if (aPos === undefined && bPos !== undefined) return -1;
    if (aPos !== undefined && bPos === undefined) return 1;
    return b.sortTime - a.sortTime;
  });
}

/**
 * Split ordered render items into the ones shown and the "+ N older" rest.
 * Running and pinned rows always show; the others fill `visibleCount` places
 * and must be newer than `maxAgeDays`. With `showAll` (a search or a filter is
 * on) nothing is held back. A list with nothing shown shows its older rows.
 */
export function truncateRenderItems<T extends RenderItem>(items: T[], { showAll, visibleCount, maxAgeDays, now = Date.now() }: { showAll: boolean; visibleCount: number; maxAgeDays: number; now?: number }): { visible: T[]; older: T[] } {
  if (showAll) return { visible: items, older: [] };
  let visible: T[] = [];
  let older: T[] = [];
  let count = 0;
  const ageCutoff = now - maxAgeDays * 86400000;
  for (const item of items) {
    if (item.running || item.pinned || (count < visibleCount && item.sortTime >= ageCutoff)) {
      visible.push(item);
      count++;
    } else {
      older.push(item);
    }
  }
  if (visible.length === 0 && older.length > 0) {
    visible = older;
    older = [];
  }
  return { visible, older };
}

/**
 * A folder's name for a row of the flat list. A Claude worktree
 * (<repo>/.claude/worktrees/<name>) reads "<repo folder>/<name>", since its own
 * last segments say nothing; a folder inside a project reads as that project's
 * header does (`rootLabel`); any other folder by its last two segments.
 */
export function sessionFolderLabel(projectPath: string | null | undefined, rootLabel: string | null = null): string {
  if (!projectPath) return '';
  const worktree = projectPath.match(/^(.+?)\/\.claude\/worktrees\/([^/]+)\/?$/);
  if (worktree) {
    const root = present(worktree[1], 'repository of the worktree');
    const repo = root.split(/[\\/]/).filter(Boolean).pop() || root;
    return `${repo}/${worktree[2]}`;
  }
  if (rootLabel) return rootLabel;
  return projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
}

/**
 * The one list of the flat view, shaped like a folder so it goes through the
 * same processing: every folder's sessions (worktrees too), once each, and
 * `folderLabels` saying where each lives.
 */
export function flatSessionsFolder(folders: SidebarFolder[], labelOf: (projectPath: string) => string): SidebarFolder {
  const sessions: SidebarSession[] = [];
  const folderLabels = new Map<string, string>();
  for (const folder of folders) {
    const label = labelOf(folder.projectPath);
    for (const session of folder.sessions) {
      if (folderLabels.has(session.sessionId)) continue;
      folderLabels.set(session.sessionId, label);
      sessions.push(session);
    }
  }
  return { projectPath: FLAT_SESSIONS_KEY, sessions, folderLabels };
}
