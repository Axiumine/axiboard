// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project as the renderer is handed it (projects.ts): the row, its folders, tracks, schedules and files.

import { pathToFileURL } from 'url';
import path from 'path';
import { findIcon } from './project-icons';
import { scheduleNode } from './project-schedules';
import type { ScheduleRow } from './project-schedules';
import { state } from './projects-state';
import { dataDir, orNull } from './projects-fs';
import { addedFilesAtRoot, hasNote } from './projects-files';
import type { ProjectFolderRow, ProjectRow, SessionLike, TrackRow } from './projects-types';

interface TrackNode {
  id: string;
  projectId: string;
  name: string;
  cwd: string | null;
  cli: string | null;
  status: string;
  sortOrder: number;
  created: string;
  sessions: SessionLike[];
}

export function trackNode(row: TrackRow): TrackNode {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    cwd: orNull(row.cwd),
    cli: orNull(row.cli),
    status: row.status || 'active',
    sortOrder: row.sortOrder || 0,
    created: row.created,
    sessions: [],
  };
}

export interface ProjectNode {
  id: string;
  name: string;
  slug: string;
  root: string;
  icon: string | null;
  iconUrl: string | null;
  status: string;
  sharedBranch: boolean;
  branchName: string | null;
  defaultCwd: string | null;
  /** The Claude account chosen for it (claude-accounts.ts), null for none. */
  claudeConfigDir?: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  starred: boolean;
  starRank: number | null;
  created: string;
  modified: string;
  lastActivity: string | null;
  sessionCount: number;
  addedFilesPath: string;
  addedFiles: ReturnType<typeof addedFilesAtRoot>['files'];
  hasNote: boolean;
  folders: Array<{ path: string; mode: string; sourcePath: string | null; branch: string | null; sortOrder: number }>;
  tracks: TrackNode[];
  schedules: Array<ReturnType<typeof scheduleNode>>;
  sessions: SessionLike[];
}

export function projectIconsDir(): string {
  return state.iconsDir || path.join(dataDir(), 'project-icons');
}

/** The version of its picture, which a phone asks for with get-project-icon, and the file the window shows. Both null: the square shows the initials. */
function iconFields(row: ProjectRow): { icon: string | null; iconUrl: string | null } {
  const iconFile = findIcon(projectIconsDir(), row.id, row.icon);
  return iconFile ? { icon: row.icon, iconUrl: pathToFileURL(iconFile).href } : { icon: null, iconUrl: null };
}

function workFields(row: ProjectRow) {
  const shared: unknown = row.sharedBranch;
  return {
    status: row.status || 'active',
    sharedBranch: shared === undefined ? true : !!shared,
    branchName: orNull(row.branchName),
    defaultCwd: orNull(row.defaultCwd),
    claudeConfigDir: orNull(row.claudeConfigDir),
  };
}

function sidebarFields(row: ProjectRow) {
  return {
    snoozedUntil: orNull(row.snoozedUntil),
    snoozedAt: orNull(row.snoozedAt),
    starred: !!row.starred,
    // Its place in the Starred section (pinned-order.js), null until a drag.
    starRank: row.starred && Number.isInteger(row.starRank) ? row.starRank : null,
  };
}

const folderNode = (f: ProjectFolderRow) => ({
  path: f.path,
  mode: f.mode || 'in-place',
  sourcePath: orNull(f.sourcePath),
  branch: orNull(f.branch),
  sortOrder: f.sortOrder || 0,
});

export function projectNode(row: ProjectRow, folderRows: ProjectFolderRow[] = [], trackRows: TrackRow[] = [], scheduleRows: ScheduleRow[] = []): ProjectNode {
  const added = addedFilesAtRoot(row.root);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    root: row.root,
    ...iconFields(row),
    ...workFields(row),
    ...sidebarFields(row),
    created: row.created,
    modified: row.modified,
    lastActivity: null,
    sessionCount: 0,
    addedFilesPath: added.dirPath,
    addedFiles: added.files,
    // The page marks its Note button while this holds.
    hasNote: hasNote(row.root),
    folders: folderRows.map(folderNode),
    tracks: trackRows.map(trackNode),
    schedules: scheduleRows.map(scheduleNode),
    sessions: [],
  };
}

export function loadProjectNode(id: string): ProjectNode | null {
  const row = state.db.getProject(id);
  if (!row) return null;
  return projectNode(row, state.db.listProjectFolders(id), state.db.listTracks(id), state.db.listSchedulesByProject(id));
}
