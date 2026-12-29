// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's lists: pinned, opened and agent files (CLAUDE.md, AGENTS.md, memory), in the desktop's sections.
import { buildFilesSections, FILES_FILTERS, type FileEntry, type FilesFilter } from '@axiboard/shared/files-sections';
import type { MemoriesAnswer, OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

export interface ListedData {
  readonly opened: OpenedFilesAnswer;
  readonly memories: MemoriesAnswer;
  readonly projects: readonly Project[];
}

export type ListedRow = { readonly key: string; readonly title: string } | { readonly key: string; readonly file: FileEntry; readonly pinned: boolean; readonly opened: boolean };

export async function readListed(link: Link): Promise<ListedData> {
  const [opened, memories, tree] = await Promise.all([act(link, 'get-opened-files'), act(link, 'get-memories'), act(link, 'get-project-tree', false)]);
  return { opened, memories, projects: tree.projects };
}

/** Each section's title, then its files. */
export function listedRows({ opened, memories, projects }: ListedData, filter: FilesFilter): ListedRow[] {
  const built = buildFilesSections({
    agents: memories,
    opened,
    filter,
    projects: projects.map(({ id, name, root, folders }) => ({ id, name, root, folders })),
  });
  const pinned = new Set(opened.pinned.map((file) => file.filePath));
  const seen = new Set(opened.opened.map((file) => file.filePath));
  const sections = [
    { key: 'pinned', title: 'Pinned', files: built.pinned },
    ...built.pinnedGroups.map((group) => ({ key: `pinned-group:${group.key}`, title: group.label, files: group.files })),
    { key: 'opened', title: 'Opened', files: built.opened },
    ...built.groups.map((group) => ({ key: `group:${group.key}`, title: group.label, files: group.files })),
  ];
  return sections.filter((section) => section.files.length).flatMap(({ key, title, files }) => [{ key, title }, ...files.map((file) => ({ key: `${key}:${file.filePath}`, file, pinned: pinned.has(file.filePath), opened: seen.has(file.filePath) }))]);
}

/** The filter after this one, around the end. */
export function nextFilter(filter: FilesFilter): FilesFilter {
  const at = FILES_FILTERS.findIndex(([key]) => key === filter);
  return FILES_FILTERS[(at + 1) % FILES_FILTERS.length]?.[0] ?? 'all';
}

export const filterLabel = (filter: FilesFilter): string => FILES_FILTERS.find(([key]) => key === filter)?.[1] ?? 'All files';

/** Why a listed file cannot be opened, or null when it can. */
export function unopenable(file: FileEntry): string | null {
  if (file.unreachable) return `${file.filePath} cannot be reached on the computer now. Try again in a moment.`;
  return file.exists === false ? `${file.filePath} is no longer on the computer.` : null;
}
