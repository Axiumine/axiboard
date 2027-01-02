// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Href } from 'expo-router';

import { buildFilesSections, type FileEntry, type FilesFilter, type FilesProject } from '@axiboard/shared/files-sections';
import type { ListedDraft } from '@axiboard/shared/remote/dto-drafts';
import type { MemoriesAnswer, OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';

import type { LocalOpened } from './local-opened';

// The rows of the Files page: the computer's files in the desktop's sections, and what this device opened by itself.

/** What is pinned among which others: all of them in their order, and those in sight beside this one. */
export type Pins = { all: readonly string[]; shown: readonly string[] };

export type FileRow = { key: string; file: FileEntry; pinned: boolean; opened: boolean; pins: Pins; local?: LocalOpened; draft?: ListedDraft };
/** The group of a project, which can be pinned to the top: `key` names it to the computer. */
export type FileGroup = { key: string; label: string; pinned: boolean; pins: Pins };
export type FileSection = { key: string; title: string; group?: FileGroup; data: FileRow[] };

const NO_PINS: Pins = { all: [], shown: [] };
const pathsOf = (files: readonly { filePath: string }[] | undefined): string[] => (files ?? []).map(({ filePath }) => filePath);

export function localSections(title: string, local: readonly LocalOpened[]): FileSection[] {
  const data = local.map((entry) => ({
    key: `local:${entry.uri}`,
    file: { filePath: entry.uri, filename: entry.name, displayPath: new Date(entry.openedAt).toLocaleString() },
    pinned: false,
    opened: false,
    pins: NO_PINS,
    local: entry,
  }));
  return data.length ? [{ key: 'local', title, data }] : [];
}

/** The files with text that is not saved, first as on the desktop. One whose file is gone still opens: its text is all there is. */
export function draftSections(drafts: readonly ListedDraft[]): FileSection[] {
  const data = drafts.map((draft) => ({
    key: `draft:${draft.id}`,
    file: { filePath: `${draft.displayPath}/${draft.filename}`, filename: draft.filename, displayPath: draft.exists || draft.unreachable ? draft.displayPath : 'File not found · changes kept', exists: true, unreachable: draft.unreachable },
    pinned: false,
    opened: false,
    pins: NO_PINS,
    draft,
  }));
  return data.length ? [{ key: 'drafts', title: 'Unsaved changes', data }] : [];
}

/** Where a file with a draft opens. */
export function draftHref({ place }: ListedDraft): Href {
  return { pathname: '/file', params: 'listed' in place ? { listed: place.listed } : { root: place.root, path: place.relativePath } };
}

type Lists = { memories: MemoriesAnswer | undefined; opened: OpenedFilesAnswer | undefined; filter: FilesFilter; projects: FilesProject[] };

/** The desktop's sections (shared/src/files-sections), those that hold a file. */
export function computerSections({ memories, opened, filter, projects }: Lists): FileSection[] {
  if (!opened && !memories) return [];
  const built = buildFilesSections({ agents: memories, opened, filter, projects });
  const pinned = pathsOf(opened?.pinned);
  const openedPaths = new Set(pathsOf(opened?.opened));
  const rows = (key: string, files: FileEntry[]): FileRow[] => {
    const pins = { all: pinned, shown: pathsOf(files).filter((path) => pinned.includes(path)) };
    return files.map((file) => ({ key: `${key}:${file.filePath}`, file, pinned: pinned.includes(file.filePath), opened: openedPaths.has(file.filePath), pins }));
  };
  const projectPins = { all: opened?.pinnedProjects ?? [], shown: built.pinnedGroups.flatMap(({ pinKey }) => pinKey ?? []) };
  const groups = (list: typeof built.groups, isPinned: boolean): FileSection[] =>
    list.map(({ key, pinKey, label, files }) => ({
      key: `${isPinned ? 'pinned-group' : 'group'}:${key}`,
      title: label,
      data: rows(key, files),
      ...(pinKey && { group: { key: pinKey, label, pinned: isPinned, pins: projectPins } }),
    }));
  return [{ key: 'pinned', title: 'Pinned', data: rows('pinned', built.pinned) }, ...groups(built.pinnedGroups, true), { key: 'opened', title: 'Opened', data: rows('opened', built.opened) }, ...groups(built.groups, false)].filter(({ data }) => data.length);
}
