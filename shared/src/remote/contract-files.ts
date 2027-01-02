// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods of the Files page: the files opened and pinned in the app, and the agents' files (part of contract.ts, which
// has the rules).

import type { LineEnds } from '../line-ends';
import type { DraftPlace, FileDraftAnswer, FileDraftKept, ListedDraft } from './dto-drafts';
import type { FileWatched, FoundFiles, MemoriesAnswer, OpenedFileAdded, OpenedFilesAnswer, ProjectFile, SidebarCounts } from './dto-files';

type FilesPageMethods = {
  'get-memories': { params: []; result: MemoriesAnswer };
  'get-opened-files': { params: []; result: OpenedFilesAnswer };
  'get-sidebar-counts': { params: []; result: SidebarCounts };
  'add-opened-file': { params: [p1: string]; result: OpenedFileAdded };
  'remove-opened-file': { params: [p1: string]; result: OpenedFilesAnswer };
  'set-file-pinned': { params: [p1: string, p2: boolean]; result: OpenedFilesAnswer };
  // Among the pinned ones: the place it takes. A project's group is named by its `folder` of get-memories.
  'move-pinned-file': { params: [p1: string, p2: number]; result: OpenedFilesAnswer };
  'move-pinned-files-project': { params: [p1: string, p2: number]; result: OpenedFilesAnswer };
  'set-files-project-pinned': { params: [p1: string, p2: boolean]; result: OpenedFilesAnswer };
  'read-listed-file': { params: [p1: string]; result: ProjectFile };
  // The unsaved text of a file: `seen` is the stamp of the draft the device last saw, null for none. One that changed since is left as it is.
  'get-file-draft': { params: [p1: DraftPlace]; result: FileDraftAnswer };
  'save-file-draft': { params: [p1: DraftPlace, p2: { content: string; base: string; seen?: string | null }]; result: FileDraftKept };
  'drop-file-draft': { params: [p1: DraftPlace, p2?: string | null]; result: FileDraftKept };
  'list-file-drafts': { params: []; result: ListedDraft[] };
  // A file open on the device: told when it changes on disk, until it is let go or the connection ends. And the text its marks are measured from.
  'watch-open-file': { params: [p1: DraftPlace]; result: FileWatched };
  'unwatch-open-file': { params: [p1: string]; result: boolean };
  'get-file-change-base': { params: [p1: DraftPlace]; result: { base: string | null } };
  // Go to File: what is typed, over the folders of a project. The computer matches, with the rules of quick-open-match.
  'find-project-files': { params: [p1: string[], p2: string, p3?: number | null]; result: FoundFiles };
  // The line ends of the whole file, changed in it while it is still of `p3`, the version read.
  'set-file-line-ends': { params: [p1: DraftPlace, p2: LineEnds, p3: string]; result: { ok: boolean; version?: string; error?: string; code?: string } };
  'save-listed-file': { params: [p1: string, p2: string, p3?: string | null | undefined]; result: unknown };
};

export type { FilesPageMethods };
