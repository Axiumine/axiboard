// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The groups of rows the Files tab draws (FilesList.tsx), from the sections
// files-list.ts decides.
import type { FileEntry, FilesGroup, FilesSections } from './files-list';
import type { GroupModel, Pins, RowModel } from './FilesList';

export interface GroupsInput {
  sections: FilesSections;
  /** The rows of the files with unsaved changes. */
  unsaved: RowModel[];
  /** The files dropped on the app. */
  openedPaths: ReadonlySet<string>;
  /** The files with a tab somewhere. */
  openPaths: ReadonlySet<string>;
  isAgent: (filePath: string) => boolean;
  isPinned: (filePath: string) => boolean;
  /** What the drags of pinned files are told apart by, with a number for each group. */
  pinType: string;
}

type RowsOf = (files: FileEntry[], listed?: (filePath: string) => boolean) => RowModel[];

/** The rows of one group after another: its pinned ones are ordered among themselves. */
function rowsMaker({ sections, openedPaths, openPaths, isAgent, isPinned, pinType }: GroupsInput): RowsOf {
  // "Opened files" lists open files in its groups; the other filters under Opened only.
  const openView = sections.filter === 'opened';
  const isListed = (filePath: string): boolean => openView && (openPaths.has(filePath) || openedPaths.has(filePath));
  let sortables = 0;
  return (files, listed = isListed) => {
    const pins: Pins = { type: `${pinType}-${sortables++}`, paths: files.map((f) => f.filePath).filter(isPinned) };
    return files.map((file) => ({
      file,
      kind: {
        agent: isAgent(file.filePath),
        opened: openedPaths.has(file.filePath),
        pinned: isPinned(file.filePath),
        listed: listed(file.filePath),
        pins,
      },
    }));
  };
}

const plainGroup = (key: string, label: string, className: string, rows: RowModel[]): GroupModel => ({ key, label, className, project: null, rows });

export function buildGroups(input: GroupsInput): GroupModel[] {
  const { sections, unsaved } = input;
  const rowsOf = rowsMaker(input);
  const groups: GroupModel[] = [];
  if (unsaved.length) groups.push(plainGroup('__unsaved__', 'Unsaved changes', 'files-unsaved-group', unsaved));
  if (sections.pinned.length) groups.push(plainGroup('__pinned__', 'Pinned', 'files-pinned-group', rowsOf(sections.pinned)));
  const shownPinned = sections.pinnedGroups.map((g) => String(g.pinKey));
  const projectGroup = (group: FilesGroup, pinned: boolean): GroupModel => ({
    key: group.key,
    label: group.label,
    className: '',
    rows: rowsOf(group.files),
    project: group.pinKey ? { key: group.pinKey, pinned, shownPinned } : null,
  });
  for (const group of sections.pinnedGroups) groups.push(projectGroup(group, true));
  if (sections.opened.length)
    groups.push(
      plainGroup(
        '__opened__',
        'Opened',
        '',
        rowsOf(sections.opened, () => true),
      ),
    );
  for (const group of sections.groups) groups.push(projectGroup(group, false));
  return groups;
}
