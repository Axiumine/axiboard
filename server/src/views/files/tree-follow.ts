// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes with a file or a folder that a tree renames, moves or puts in the Trash, as in the desktop: its editor tabs,
// and the unsaved text of one in the Trash. The engine moves that of a renamed or moved one by itself.
import { isWithin } from '@axiboard/shared/file-selection';
import type { Link } from '../../link/link';
import type { Preferences } from '../../ui/preferences';
import { listDrafts } from './editor-drafts';
import { changeAllTabs, type Tab } from './editor-tabs';

interface Move {
  readonly from: string;
  readonly to: string;
  /** The folder of the tree it is in now. */
  readonly root: string;
}

/** The tab where its file went: under the folder it was read from, else under the one it went to. */
function movedTab(tab: Tab, { from, to, root }: Move): Tab {
  if (!isWithin(tab.path, from)) return tab;
  const path = `${to}${tab.path.slice(from.length)}`;
  if (tab.root === undefined) return { ...tab, path };
  const folder = isWithin(path, tab.root) ? tab.root : root;
  return { ...tab, path, root: folder, rel: path.slice(folder.length + 1) };
}

/** The tabs of every editor follow a file or a folder renamed or moved: one file has one tab in a place. */
export function followMove(preferences: Preferences, move: Move): void {
  changeAllTabs(preferences, (tabs) => tabs.map((tab) => movedTab(tab, move)).filter((tab, at, list) => list.findIndex((other) => other.path === tab.path) === at));
}

/** What went to the Trash: its tabs close and its unsaved changes are discarded, as the question said. */
export async function followTrash(link: Link, preferences: Preferences, gone: readonly string[]): Promise<void> {
  const went = (path: string): boolean => gone.some((one) => isWithin(path, one));
  changeAllTabs(preferences, (tabs) => tabs.filter((tab) => !went(tab.path)));
  const drafts = await listDrafts(link);
  for (const { filePath } of drafts.filter((draft) => went(draft.filePath))) await link.computer('draft-remove', filePath, {});
}
