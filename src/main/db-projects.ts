// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects of the database (db.ts), the folders attached to them and their tracks.

import type Database from 'better-sqlite3';
import { updatePatch } from './db-patch';
import type { Statements } from './db-statements';
import type { ProjectFolderInput, ProjectFolderRow, ProjectInput, ProjectRow, TrackInput, TrackRow } from './db-types';

const PROJECT_PATCH_KEYS = ['name', 'status', 'sharedBranch', 'branchName', 'defaultCwd', 'claudeConfigDir', 'snoozedUntil', 'snoozedAt', 'starred', 'starRank', 'icon', 'modified'];
const TRACK_PATCH_KEYS = ['name', 'cwd', 'cli', 'status', 'sortOrder'];

export function projectStore(db: Database.Database, stmts: Statements) {
  function listProjects(): ProjectRow[] {
    return stmts.projectList.all();
  }

  function getProject(id: string): ProjectRow | null {
    return stmts.projectGet.get(id) || null;
  }

  function getProjectBySlug(slug: string): ProjectRow | null {
    return stmts.projectGetBySlug.get(slug) || null;
  }

  function insertProject(row: ProjectInput): void {
    stmts.projectInsert.run(row.id, row.name, row.slug, row.root, row.status || 'active', row.sharedBranch === false ? 0 : 1, row.branchName || null, row.created, row.modified);
  }

  function updateProject(id: string, patch: Record<string, unknown>): number {
    return updatePatch(db, { table: 'projects', allowed: PROJECT_PATCH_KEYS }, id, patch);
  }

  const deleteProjectTx = db.transaction((id: string, clean?: () => void) => {
    stmts.assignmentClearProject.run(id);
    stmts.tracksDeleteByProject.run(id);
    stmts.schedulesDeleteByProject.run(id);
    stmts.projectFoldersDeleteByProject.run(id);
    stmts.planLinksDeleteByProject.run(id);
    // projects.ts exports the plan into the folder first (plan-migration.ts exportPlanFiles).
    stmts.planDocsDeleteByProject.run(id);
    stmts.planRevisionsDeleteByProject.run(id);
    stmts.planEntriesDeleteByProject.run(id);
    stmts.planImportsDeleteByProject.run(id);
    stmts.projectDelete.run(id);
    clean?.();
  });

  function deleteProject(id: string, clean?: () => void): void {
    deleteProjectTx(id, clean);
  }

  return { listProjects, getProject, getProjectBySlug, insertProject, updateProject, deleteProject };
}

export function folderStore(db: Database.Database, stmts: Statements) {
  function listProjectFolders(projectId: string): ProjectFolderRow[] {
    return stmts.projectFoldersList.all(projectId);
  }

  /** A project's language-server choices (lsp/project-servers.js), or null when none were saved. */
  function getProjectLspServers(id: string): unknown {
    const row = db.prepare<[string], { lspServers: string | null }>('SELECT lspServers FROM projects WHERE id = ?').get(id);
    if (!row || !row.lspServers) return null;
    try {
      return JSON.parse(row.lspServers);
    } catch {
      return null;
    }
  }

  function setProjectLspServers(id: string, value: unknown): number {
    return db.prepare<[string | null, string]>('UPDATE projects SET lspServers = ? WHERE id = ?').run(value ? JSON.stringify(value) : null, id).changes;
  }

  function listAllProjectFolders(): ProjectFolderRow[] {
    return stmts.projectFoldersListAll.all();
  }

  function upsertProjectFolder(row: ProjectFolderInput): void {
    stmts.projectFolderUpsert.run(row.projectId, row.path, row.mode || 'in-place', row.sourcePath || null, row.branch || null, row.sortOrder || 0);
  }

  function deleteProjectFolder(projectId: string, folderPath: string): void {
    stmts.projectFolderDelete.run(projectId, folderPath);
  }

  return { listProjectFolders, getProjectLspServers, setProjectLspServers, listAllProjectFolders, upsertProjectFolder, deleteProjectFolder };
}

export function trackStore(db: Database.Database, stmts: Statements) {
  function listTracks(projectId: string): TrackRow[] {
    return stmts.tracksList.all(projectId);
  }

  function listAllTracks(): TrackRow[] {
    return stmts.tracksListAll.all();
  }

  function getTrack(id: string): TrackRow | null {
    return stmts.trackGet.get(id) || null;
  }

  function insertTrack(row: TrackInput): void {
    stmts.trackInsert.run(row.id, row.projectId, row.name, row.cwd || null, row.cli || null, row.status || 'active', row.sortOrder || 0, row.created);
  }

  function updateTrack(id: string, patch: Record<string, unknown>): number {
    return updatePatch(db, { table: 'tracks', allowed: TRACK_PATCH_KEYS }, id, patch);
  }

  const deleteTrackTx = db.transaction((id: string, archiveSessions: boolean): string[] => {
    const track = stmts.trackGet.get(id);
    if (!track) return [];
    const sessionIds = db
      .prepare<[string], { sessionId: string }>('SELECT sessionId FROM session_meta WHERE trackId = ?')
      .all(id)
      .map((row) => row.sessionId);
    db.prepare<[string, number, string]>(
      `UPDATE session_meta SET formerTrackName = ?, trackId = NULL,
    archived = CASE WHEN ? THEN 1 ELSE archived END WHERE trackId = ?`,
    ).run(track.name, archiveSessions ? 1 : 0, id);
    stmts.trackDelete.run(id);
    // Its schedules stay in the project, under General, like its sessions.
    stmts.schedulesClearTrack.run(id);
    return sessionIds;
  });

  function deleteTrack(id: string, { archiveSessions = false }: { archiveSessions?: boolean } = {}): string[] {
    return deleteTrackTx.immediate(id, archiveSessions); // immediate: it reads before it writes
  }

  return { listTracks, listAllTracks, getTrack, insertTrack, updateTrack, deleteTrack };
}
