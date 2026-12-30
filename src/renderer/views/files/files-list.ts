// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's Files tab lists, and in which sections (files-view.ts
// draws them):
//   1. the pinned files of no project, in the order the user gave;
//   2. the pinned projects' groups, in the order the user gave;
//   3. the files opened by dropping them on the sidebar and those with a tab in
//      any editor of the app;
//   4. the agent files (CLAUDE.md, AGENTS.md, memory…), Global and by project,
//      as main.js get-memories finds them.
// A pinned file stays in the group of its project, ahead of the others, with
// every filter. The filter combo shows the opened files, the agent files or
// both. "All" lists every opened file under "Opened", with its project's name,
// next to the row its group has: the pinned ones first, in the order the user
// gave, then the others, by project then file name. "Opened files" groups them
// by the project they are in, pinned projects first; those of no project stay
// under "Opened". A search narrows every section.
// The sections themselves are in shared/src/files-sections.ts, which the phone
// app uses too; this module adds what only the window needs.
// No DOM, so node --test loads it as well.

import { FILES_FILTER_KEY, validFilesFilter } from '../../../../shared/src/files-sections';
import type { FileEntry, FilesFilter, OpenedFiles } from '../../../../shared/src/files-sections';
import { present } from '../../../common/present';

export { FILES_FILTERS, FILES_FILTER_KEY, buildFilesSections, filesSectionsEmpty, validFilesFilter } from '../../../../shared/src/files-sections';
export type { FileEntry, AgentFiles, OpenedFiles, FilesProject, FilesGroup, FilesSections, FilesFilter } from '../../../../shared/src/files-sections';

/** The opened and pinned files main answers, with the order of the pinned projects always there. */
export function knownOpened(state: { opened: FileEntry[]; pinned: FileEntry[]; pinnedProjects?: string[] }): OpenedFiles & { pinnedProjects: string[] } {
  return { opened: state.opened, pinned: state.pinned, pinnedProjects: state.pinnedProjects || [] };
}

export interface FilesStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The filter last chosen, kept across restarts. */
export function loadFilesFilter(storage: FilesStorage | null | undefined): FilesFilter {
  try {
    return validFilesFilter(storage && storage.getItem(FILES_FILTER_KEY));
  } catch {
    return 'all';
  }
}

export function saveFilesFilter(storage: FilesStorage | null | undefined, value: unknown): void {
  try {
    if (storage) storage.setItem(FILES_FILTER_KEY, validFilesFilter(value));
  } catch {
    /* storage is not available */
  }
}

/** Where a pinned file goes when moved one step up (-1) or down (+1); null when it cannot. */
export function pinnedStep(pinnedPaths: string[], filePath: string, step: number): number | null {
  const from = pinnedPaths.indexOf(filePath);
  const to = from + step;
  if (from < 0 || to < 0 || to >= pinnedPaths.length) return null;
  return to;
}

/**
 * Where a pinned project or file goes when moved one step up or down among
 * those in sight (a file: among the pinned ones of its group): the index, among
 * all the pinned ones, of the neighbour it passes. Null when it cannot.
 */
export function pinnedShownStep(allKeys: string[], shownKeys: string[], key: string, step: number): number | null {
  const to = pinnedStep(shownKeys, key, step);
  if (to === null) return null;
  const index = allKeys.indexOf(present(shownKeys[to], 'key of the neighbour'));
  return index < 0 || !allKeys.includes(key) ? null : index;
}

export interface SelectionClick {
  selected: Set<string>;
  order: string[];
  anchor: string | null;
  clicked: string;
  range?: boolean;
}

/**
 * The rows selected after a click that holds a modifier: Ctrl/Cmd adds or
 * takes one, Shift takes every row from the last one clicked (`anchor`).
 * `order` are the paths of the rows as they show.
 */
export function selectionAfterClick({ selected, order, anchor, clicked, range = false }: SelectionClick): { selected: Set<string>; anchor: string } {
  const next = new Set(selected);
  if (range) {
    const from = anchor === null ? -1 : order.indexOf(anchor);
    const to = order.indexOf(clicked);
    if (from < 0 || to < 0) next.add(clicked);
    else for (const filePath of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(filePath);
    return { selected: next, anchor: from < 0 ? clicked : String(anchor) };
  }
  if (next.has(clicked)) next.delete(clicked);
  else next.add(clicked);
  return { selected: next, anchor: clicked };
}

/**
 * Where a pinned file dragged onto another pinned one goes: before it, or
 * after it when dropped on its lower half. The index is the one the file
 * takes once moved (main.js move-pinned-file); null when nothing moves.
 */
export function pinnedDropIndex(pinnedPaths: string[], fromPath: string, targetPath: string, after: boolean): number | null {
  const from = pinnedPaths.indexOf(fromPath);
  const target = pinnedPaths.indexOf(targetPath);
  if (from < 0 || target < 0 || from === target) return null;
  let to = after ? target + 1 : target;
  if (from < to) to -= 1;
  return to === from ? null : to;
}
