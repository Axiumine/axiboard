// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window-restore.js — the windows of their own (the Task Manager, Stats, a
// project's tab, a session) that were open when Axiboard closed, as a list kept
// in the settings, and that list read back at the next start to open them again
// where they were. A session's window comes back only when one of its sessions
// still runs (herdr-core kept it): none is started for it.
import type { BrowserWindow } from 'electron';
import { isMapWindow } from '../common/session-map-window';
import { fieldsOf, isList } from '../common/unknown-values';

export const MAX_WINDOWS = 24;

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** A window as kept in the settings: a tool window by kind, a project window by project and tab, a session's by its scope and sessions. */
export interface SavedWindow {
  kind: string;
  projectId?: string | undefined;
  tab?: string | undefined;
  scope?: string;
  sessionIds?: string[];
  bounds?: Bounds | null;
}
/** An open session window: the name its panes' layout is kept under (`window:<scope>`), and its sessions. */
export interface OpenSessionWindow {
  win: WindowLike;
  scope: string;
  sessionIds: string[];
}
type WindowLike = Pick<BrowserWindow, 'isDestroyed' | 'isMinimized' | 'getNormalBounds' | 'getBounds'>;
/** What `windowsToRestore` returns: the entry as it can be opened again. */
interface WindowToRestore {
  kind: string;
  projectId?: string | undefined;
  tab?: string | undefined;
  scope?: string;
  sessionIds?: string[];
  bounds?: Bounds;
}
interface RestoreRules {
  toolKinds: ReadonlySet<string>;
  projectTabs: ReadonlySet<unknown>;
  projectExists: (projectId: string) => unknown;
  sessionRuns: (sessionId: string) => boolean;
}

function boundsOf(win: WindowLike): Bounds | null {
  try {
    const b = win.isMinimized() ? win.getNormalBounds() : win.getBounds();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  } catch {
    return null;
  }
}

type WindowsByKey = Iterable<[string, WindowLike | null | undefined]> | null | undefined;

/** The windows still there, each with the key it is kept under. */
function* stillOpen(windows: WindowsByKey): Generator<[string, WindowLike]> {
  for (const [key, win] of windows || []) if (win && !win.isDestroyed()) yield [key, win];
}

/**
 * The open windows as the list to keep: tool windows by kind, project
 * windows by project and tab (`${projectId}\n${tab}` keys), session windows
 * by their sessions, each with its place and size.
 */
export function describeOpenWindows(toolWindows: WindowsByKey, projectWindows: WindowsByKey, sessionWindows: readonly OpenSessionWindow[] = []): SavedWindow[] {
  const list: SavedWindow[] = [];
  for (const [kind, win] of stillOpen(toolWindows)) list.push({ kind, bounds: boundsOf(win) });
  for (const [key, win] of stillOpen(projectWindows)) {
    const [projectId, tab] = key.split('\n');
    list.push({ kind: 'project', projectId, tab, bounds: boundsOf(win) });
  }
  for (const { win, scope, sessionIds } of sessionWindows) list.push({ kind: 'session', scope, sessionIds, bounds: boundsOf(win) });
  return list.slice(0, MAX_WINDOWS);
}

/** Tabs that became views of another one, in a list kept by an older Axiboard: GitLab is in the Git tab. */
const MOVED_TABS: Readonly<Record<string, string>> = { gitlab: 'git' };

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

function cleanBounds(bounds: unknown): Bounds | null {
  const { x, y, width, height } = fieldsOf(bounds);
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(width) || !isFiniteNumber(height)) return null;
  if (width < 100 || height < 100 || width > 20000 || height > 20000) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

const isShortId = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 200;

/** A project's window: of a known tab, of a project that still exists. */
function projectWindow(entry: Partial<SavedWindow>, { projectTabs, projectExists }: RestoreRules): WindowToRestore | null {
  const { projectId } = entry;
  const tab = entry.tab && (MOVED_TABS[entry.tab] ?? entry.tab);
  if (isMapWindow(projectId, tab)) return { kind: 'project', projectId, tab };
  if (!isShortId(projectId) || !projectTabs.has(tab)) return null;
  try {
    return projectExists(projectId) ? { kind: 'project', projectId, tab } : null;
  } catch {
    return null;
  }
}

/** A session's window, with those of its sessions that still run; none when they all ended. */
function sessionWindow({ scope, sessionIds }: Partial<SavedWindow>, { sessionRuns }: RestoreRules): WindowToRestore | null {
  if (!isShortId(scope) || !isList(sessionIds)) return null;
  const running = sessionIds.filter(isShortId).filter(sessionRuns);
  return running.length ? { kind: 'session', scope, sessionIds: running } : null;
}

function windowToRestore(entry: Partial<SavedWindow>, rules: RestoreRules): WindowToRestore | null {
  if (entry.kind === 'project') return projectWindow(entry, rules);
  if (entry.kind === 'session') return sessionWindow(entry, rules);
  return typeof entry.kind === 'string' && rules.toolKinds.has(entry.kind) ? { kind: entry.kind } : null;
}

/**
 * The saved list, keeping only what can be opened again: a tool window of a
 * known kind, a project window of a known tab whose project still exists, a
 * session window with a session that still runs; each once. Bounds that make
 * no sense are dropped (the window then opens where its kind last was).
 */
export function windowsToRestore(saved: unknown, rules: RestoreRules): WindowToRestore[] {
  if (!Array.isArray(saved)) return [];
  const seen = new Set<string>();
  const out: WindowToRestore[] = [];
  // What the settings hold: an entry may be anything.
  for (const entry of saved as (Partial<SavedWindow> | null | undefined)[]) {
    if (!entry || typeof entry !== 'object' || out.length >= MAX_WINDOWS) continue;
    const item = windowToRestore(entry, rules);
    if (!item) continue;
    const key = [item.kind, item.projectId, item.tab, item.scope].join('\n');
    if (seen.has(key)) continue;
    seen.add(key);
    const bounds = cleanBounds(entry.bounds);
    out.push(bounds ? { ...item, bounds } : item);
  }
  return out;
}
