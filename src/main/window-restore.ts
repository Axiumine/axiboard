// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window-restore.js — the windows of their own (the Task Manager, Stats, a
// project's tab) that were open when Axiboard closed, as a list kept in
// the settings, and that list read back at the next start to open them again
// where they were.
import type { BrowserWindow } from 'electron';
import { fieldsOf } from '../common/unknown-values';

export const MAX_WINDOWS = 24;

interface Bounds { x: number; y: number; width: number; height: number }
/** A window as kept in the settings: a tool window by kind, a project window by project and tab. */
export interface SavedWindow {
  kind: string;
  projectId?: string;
  tab?: string;
  bounds?: Bounds | null;
}
type WindowLike = Pick<BrowserWindow, 'isDestroyed' | 'isMinimized' | 'getNormalBounds' | 'getBounds'>;
/** What `windowsToRestore` returns: the entry as it can be opened again. */
interface WindowToRestore {
  kind: string;
  projectId?: string;
  tab?: string;
  bounds?: Bounds;
}
interface RestoreRules {
  toolKinds: ReadonlySet<string>;
  projectTabs: ReadonlySet<unknown>;
  projectExists: (projectId: string) => unknown;
}

function boundsOf(win: WindowLike): Bounds | null {
  try {
    const b = win.isMinimized() ? win.getNormalBounds() : win.getBounds();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  } catch {
    return null;
  }
}

/**
 * The open windows as the list to keep: tool windows by kind, project
 * windows by project and tab (`${projectId}\n${tab}` keys), each with its
 * place and size.
 */
export function describeOpenWindows(
  toolWindows: Iterable<[string, WindowLike | null | undefined]> | null | undefined,
  projectWindows: Iterable<[string, WindowLike | null | undefined]> | null | undefined,
): SavedWindow[] {
  const list: SavedWindow[] = [];
  for (const [kind, win] of toolWindows || []) {
    if (!win || win.isDestroyed()) continue;
    list.push({ kind, bounds: boundsOf(win) });
  }
  for (const [key, win] of projectWindows || []) {
    if (!win || win.isDestroyed()) continue;
    const [projectId, tab] = String(key).split('\n');
    list.push({ kind: 'project', projectId, tab, bounds: boundsOf(win) });
  }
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

/**
 * The saved list, keeping only what can be opened again: a tool window of a
 * known kind, a project window of a known tab whose project still exists;
 * each once. Bounds that make no sense are dropped (the window then opens
 * where its kind last was).
 */
export function windowsToRestore(saved: unknown, { toolKinds, projectTabs, projectExists }: RestoreRules): WindowToRestore[] {
  if (!Array.isArray(saved)) return [];
  const seen = new Set<string>();
  const out: WindowToRestore[] = [];
  for (const entry of saved as Partial<SavedWindow>[]) {
    if (!entry || typeof entry !== 'object' || out.length >= MAX_WINDOWS) continue;
    let key: string;
    let item: WindowToRestore;
    if (entry.kind === 'project') {
      const { projectId } = entry;
      const tab = entry.tab && (MOVED_TABS[entry.tab] ?? entry.tab);
      if (typeof projectId !== 'string' || !projectId || projectId.length > 200) continue;
      if (!projectTabs.has(tab)) continue;
      let exists = false;
      try { exists = !!projectExists(projectId); } catch {}
      if (!exists) continue;
      key = `project\n${projectId}\n${tab}`;
      item = { kind: 'project', projectId, tab };
    } else {
      if (typeof entry.kind !== 'string' || !toolKinds.has(entry.kind)) continue;
      key = entry.kind;
      item = { kind: entry.kind };
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const bounds = cleanBounds(entry.bounds);
    if (bounds) item.bounds = bounds;
    out.push(item);
  }
  return out;
}
