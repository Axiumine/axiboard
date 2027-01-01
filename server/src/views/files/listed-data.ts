// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's lists: pinned, opened and agent files (CLAUDE.md, AGENTS.md, memory), in the desktop's sections.
import { buildFilesSections, FILES_FILTERS, type FileEntry, type FilesFilter, type FilesGroup, type OpenFile } from '@axiboard/shared/files-sections';
import type { MemoriesAnswer, OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { draftNote, listDrafts, type DraftEntry } from './editor-drafts';

export interface ListedData {
  readonly opened: OpenedFilesAnswer;
  readonly memories: MemoriesAnswer;
  readonly projects: readonly Project[];
  /** The files with unsaved changes. */
  readonly drafts: readonly DraftEntry[];
}

/**
 * A project's heading can be pinned above the others: `pin` says which and whether it is. `elsewhere`: a file that is
 * listed only because an editor has a tab of it, which is read as any file of the computer. `listed`: one the desktop
 * has "Close" for, which closes its tabs and takes it off the list.
 */
export type ListedRow =
  { readonly key: string; readonly title: string; readonly pin?: { readonly key: string; readonly pinned: boolean } } | { readonly key: string; readonly file: FileEntry; readonly pinned: boolean; readonly opened: boolean; readonly listed?: boolean; readonly elsewhere?: boolean; readonly note?: string };

/** The files with a tab in an editor, of a project's editor with that project. Untitled ones have no file yet. */
export function openFilesOf(tabs: Readonly<Record<string, readonly { readonly path: string; readonly untitled?: boolean | undefined }[]>>): OpenFile[] {
  return Object.entries(tabs).flatMap(([scope, list]) => {
    const project = scope.startsWith('project:') ? { projectId: scope.slice('project:'.length) } : {};
    return list.filter((tab) => !tab.untitled).map((tab) => ({ filePath: tab.path, ...project }));
  });
}

/** A heading of the list and its files. */
type Section = Extract<ListedRow, { title: string }> & { readonly files: readonly FileEntry[] };

export async function readListed(link: Link): Promise<ListedData> {
  // With no store to ask, the lists are shown without them.
  const unsaved = listDrafts(link).catch((): DraftEntry[] => []);
  const [opened, memories, tree, drafts] = await Promise.all([act(link, 'get-opened-files'), act(link, 'get-memories'), act(link, 'get-project-tree', false), unsaved]);
  return { opened, memories, projects: tree.projects, drafts };
}

/** The files the computer lists: those it reads for the list. */
function listedPaths({ opened, memories }: ListedData): Set<string> {
  const agents = [...memories.global.files, ...memories.projects.flatMap((project) => project.files)];
  return new Set([...opened.opened, ...opened.pinned, ...agents].map((file) => file.filePath));
}

/** The files with unsaved changes stand first whatever is listed, as in the desktop: one that is gone opens too. */
function unsavedRows({ drafts }: ListedData, listed: ReadonlySet<string>, pinned: ReadonlySet<string>): ListedRow[] {
  const rows = drafts.map((draft): ListedRow => {
    const { filePath, unreachable } = draft;
    const file = { filePath, filename: filePath.slice(filePath.lastIndexOf('/') + 1), displayPath: filePath, exists: !unreachable, unreachable };
    return { key: `unsaved:${filePath}`, file, pinned: pinned.has(filePath), opened: false, note: draftNote(draft), ...(listed.has(filePath) ? {} : { elsewhere: true }) };
  });
  return rows.length ? [{ key: 'unsaved', title: 'Unsaved changes' }, ...rows] : [];
}

/** Each section's title, then its files. */
export function listedRows(data: ListedData, filter: FilesFilter, open: readonly OpenFile[] = []): ListedRow[] {
  const { opened, memories, projects } = data;
  const listed = listedPaths(data);
  const built = buildFilesSections({
    agents: memories,
    opened,
    filter,
    open: [...open],
    projects: projects.map(({ id, name, root, folders }) => ({ id, name, root, folders })),
  });
  const pinned = new Set(opened.pinned.map((file) => file.filePath));
  const seen = new Set(opened.opened.map((file) => file.filePath));
  const tabbed = new Set(open.map((file) => file.filePath));
  // Those under "Opened", and with "Opened files" every open one, as in the desktop.
  const closable = (section: string, filePath: string): boolean => section === 'opened' || (filter === 'opened' && (seen.has(filePath) || tabbed.has(filePath)));
  const rowOf = (section: string, file: FileEntry): ListedRow => ({
    key: `${section}:${file.filePath}`,
    file,
    pinned: pinned.has(file.filePath),
    opened: seen.has(file.filePath),
    ...(closable(section, file.filePath) ? { listed: true } : {}),
    ...(listed.has(file.filePath) ? {} : { elsewhere: true }),
  });
  const group =
    (prefix: string, above: boolean) =>
    (one: FilesGroup): Section => ({ key: `${prefix}:${one.key}`, title: one.label, files: one.files, ...(one.pinKey ? { pin: { key: one.pinKey, pinned: above } } : {}) });
  const sections: Section[] = [{ key: 'pinned', title: 'Pinned', files: built.pinned }, ...built.pinnedGroups.map(group('pinned-group', true)), { key: 'opened', title: 'Opened', files: built.opened }, ...built.groups.map(group('group', false))];
  const sectioned = sections.filter((section) => section.files.length).flatMap(({ files, ...heading }) => [heading, ...files.map((file) => rowOf(heading.key, file))]);
  return [...unsavedRows(data, listed, pinned), ...sectioned];
}

const NEXT: Readonly<Record<FilesFilter, FilesFilter>> = { all: 'agents', agents: 'opened', opened: 'all' };

/** The filter after this one, around the end. */
export const nextFilter = (filter: FilesFilter): FilesFilter => NEXT[filter];

export const filterLabel = (filter: FilesFilter): string => String(new Map(FILES_FILTERS).get(filter));

/** Why a listed file cannot be opened, or null when it can. */
export function unopenable(file: FileEntry): string | null {
  if (file.unreachable) return `${file.filePath} cannot be reached on the computer now. Try again in a moment.`;
  return file.exists === false ? `${file.filePath} is no longer on the computer.` : null;
}
