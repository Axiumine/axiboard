// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files open in the editor, a set of tabs for each place that has an editor (a project, the opened files, a
// session), kept over a restart in the preferences. The rules of the bar are the desktop's (shared/src/editor-tabs-model).
import { editorPinnedFirst, editorTabsAfterPin } from '@axiboard/shared/editor-tabs-model';
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { ViewTarget } from '../../ui/contract';
import { preference, type Preferences } from '../../ui/preferences';
import { refPath, type FileRef } from './document';

export interface Tab {
  /** The file's path on this computer: its name in the bar, and its draft's. */
  readonly path: string;
  /** Of a file of a project's folder: that folder, and the path in it. */
  readonly root?: string | undefined;
  readonly rel?: string | undefined;
  /** Read as the viewer beside a terminal reads: any file of the computer. */
  readonly anyPath?: boolean | undefined;
  /** A new file with no name of its own yet: its save asks for one. */
  readonly untitled?: boolean | undefined;
  pinned: boolean;
  /** The higher, the later it was shown. */
  used: number;
  /** Where the cursor was, from 1. */
  line?: number | undefined;
  column?: number | undefined;
}

type Tabs = Readonly<Record<string, readonly Tab[]>>;

/** The most tabs of one place: the ones used longest ago go first, never a pinned one. */
const MOST_TABS = 40;

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const count = (value: unknown): number | undefined => (typeof value === 'number' && value > 0 ? value : undefined);

function tabFrom(stored: unknown): Tab[] {
  const { path, root, rel, anyPath, untitled, pinned, used, line, column } = isRecord(stored) ? stored : {};
  if (typeof path !== 'string' || !path) return [];
  return [{ path, root: text(root), rel: text(rel), anyPath: anyPath === true, untitled: untitled === true, pinned: pinned === true, used: count(used) ?? 0, line: count(line), column: count(column) }];
}

const readTabs = (stored: unknown): Tabs | undefined => (isRecord(stored) ? Object.fromEntries(Object.entries(stored).map(([scope, tabs]) => [scope, editorPinnedFirst((isList(tabs) ? tabs : []).flatMap(tabFrom))])) : undefined);

export const EDITOR_TABS = preference<Tabs>('editorTabs', {}, readTabs);

/** Which set of tabs a target's editor has: its session's, its project's, or the opened files'. */
export function scopeOfTarget({ projectId, sessionId }: ViewTarget): string {
  if (sessionId !== undefined) return `session:${sessionId}`;
  return projectId === undefined ? 'listed' : `project:${projectId}`;
}

export function refOf({ path, root, rel, anyPath }: Tab): FileRef {
  if (root !== undefined && rel !== undefined) return { root, path: rel };
  return anyPath ? { filePath: path, anyPath } : { filePath: path };
}

export function tabOf(ref: FileRef, more: { untitled?: boolean } = {}): Tab {
  const folder = 'filePath' in ref ? { anyPath: ref.anyPath === true } : { root: ref.root, rel: ref.path };
  return { path: refPath(ref), ...folder, ...more, pinned: false, used: 0 };
}

const highest = (tabs: readonly Tab[]): number => Math.max(0, ...tabs.map((tab) => tab.used));

/** The tab used last: the one shown. */
export const lastUsed = (tabs: readonly Tab[]): Tab | undefined => tabs.toSorted((a, b) => b.used - a.used)[0];

/** Without the ones used longest ago that are over the most, never a pinned one. */
function capped(tabs: readonly Tab[]): readonly Tab[] {
  const over = tabs.length - MOST_TABS;
  if (over <= 0) return tabs;
  const old = new Set(
    tabs
      .filter((tab) => !tab.pinned)
      .toSorted((a, b) => a.used - b.used)
      .slice(0, over),
  );
  return tabs.filter((tab) => !old.has(tab));
}

/** The tabs with this file's shown: it keeps its place, else it comes after the one shown, never among the pinned. */
export function showTab(tabs: readonly Tab[], tab: Tab): readonly Tab[] {
  const used = highest(tabs) + 1;
  const there = tabs.findIndex((one) => one.path === tab.path);
  if (there >= 0) {
    const shown = lastUsed(tabs)?.path === tab.path;
    // Shown already: nothing changes, and nothing is written.
    return shown ? tabs : tabs.map((one, at) => (at === there ? { ...one, used } : one));
  }
  const front = tabs.findIndex((one) => one === lastUsed(tabs));
  const pinned = tabs.filter((one) => one.pinned).length;
  const at = front < 0 ? tabs.length : Math.max(front + 1, pinned);
  return capped([...tabs.slice(0, at), { ...tab, used }, ...tabs.slice(at)]);
}

export const withoutTabs = (tabs: readonly Tab[], paths: ReadonlySet<string>): readonly Tab[] => tabs.filter((tab) => !paths.has(tab.path));

export function pinTab(tabs: readonly Tab[], path: string, pinned: boolean): readonly Tab[] {
  const tab = tabs.find((one) => one.path === path);
  if (!tab || tab.pinned === pinned) return tabs;
  const moving = { ...tab };
  return editorTabsAfterPin(
    tabs.map((one) => (one === tab ? moving : one)),
    moving,
    pinned,
  );
}

/** The place of the cursor kept with a tab; the same tabs when it has it already, or is not there. */
export function placedTab(tabs: readonly Tab[], path: string, { line, column }: { line: number; column: number }): readonly Tab[] {
  const moves = (tab: Tab): boolean => tab.path === path && (tab.line !== line || tab.column !== column);
  return tabs.some(moves) ? tabs.map((tab) => (moves(tab) ? { ...tab, line, column } : tab)) : tabs;
}

/** Changes the tabs of one place, and keeps them. */
export function changeTabs(preferences: Preferences, scope: string, change: (tabs: readonly Tab[]) => readonly Tab[]): readonly Tab[] {
  const all = preferences.get(EDITOR_TABS);
  const before = all[scope] ?? [];
  const after = change(before);
  if (after !== before) preferences.set(EDITOR_TABS, { ...all, [scope]: after });
  return after;
}

/** Changes the tabs of every place. */
export function changeAllTabs(preferences: Preferences, change: (tabs: readonly Tab[]) => readonly Tab[]): void {
  preferences.set(EDITOR_TABS, Object.fromEntries(Object.entries(preferences.get(EDITOR_TABS)).map(([scope, tabs]) => [scope, change(tabs)])));
}

/** A session that got another id keeps its tabs. */
export function rekeyEditorTabs(preferences: Preferences, from: string, to: string): void {
  const all = preferences.get(EDITOR_TABS);
  const { [`session:${from}`]: tabs, ...others } = all;
  if (tabs) preferences.set(EDITOR_TABS, { ...others, [`session:${to}`]: tabs });
}
