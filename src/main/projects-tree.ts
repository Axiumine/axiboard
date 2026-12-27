// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tree of projects the views show (projects.ts): every project with its folders, tracks and sessions.

import { isInside, realOrResolved } from './real-path';
import { present } from '../common/present';
import { state } from './projects-state';
import { projectNode, type ProjectNode } from './projects-nodes';
import type { ProjectRow, SessionLike } from './projects-types';

/** The project whose root contains cwd, or null. Explicit filing beats this. */
export function projectForCwd(cwd: string | null | undefined, projectRows?: ProjectRow[] | null): ProjectRow | null {
  if (!cwd) return null;
  const real = realOrResolved(cwd);
  const rows = projectRows || state.db.listProjects();
  for (const row of rows) {
    if (isInside(real, realOrResolved(row.root))) return row;
  }
  return null;
}

function nodesById(projectRows: ProjectRow[]): Map<string, ProjectNode> {
  const folderRows = state.db.listAllProjectFolders();
  const trackRows = state.db.listAllTracks();
  const scheduleRows = state.db.listSchedules();
  const byId = new Map<string, ProjectNode>();
  for (const row of projectRows) {
    byId.set(
      row.id,
      projectNode(
        row,
        folderRows.filter((f) => f.projectId === row.id),
        trackRows.filter((t) => t.projectId === row.id),
        scheduleRows.filter((t) => t.projectId === row.id),
      ),
    );
  }
  return byId;
}

/** The project whose root holds a folder, looked up once per folder. */
function cwdMatcher(projectRows: ProjectRow[]): (cwd: string | null | undefined) => string | null {
  const rootsById = new Map(projectRows.map((r) => [r.id, realOrResolved(r.root)]));
  const cwdCache = new Map<string, string | null>();
  return (cwd) => {
    if (!cwd) return null;
    const known = cwdCache.get(cwd);
    if (known !== undefined) return known;
    const real = realOrResolved(cwd);
    let found: string | null = null;
    for (const [id, root] of rootsById) {
      if (isInside(real, root)) {
        found = id;
        break;
      }
    }
    cwdCache.set(cwd, found);
    return found;
  };
}

/** A session goes under the project it is filed in, else the one its folder is in, and under its track there. */
function placeSession(session: SessionLike, byId: Map<string, ProjectNode>, projectIdForCwd: (cwd: string | null | undefined) => string | null): void {
  let pid: string | null | undefined = session.projectId && byId.has(session.projectId) ? session.projectId : null;
  if (!pid) pid = projectIdForCwd(session.projectPath);
  if (!pid) return;
  const node = present(byId.get(pid), 'project of the session');
  const track = session.trackId ? node.tracks.find((t) => t.id === session.trackId) : null;
  (track ? track.sessions : node.sessions).push(session);
}

const byModified = (a: SessionLike, b: SessionLike): number => new Date(b.modified || 0).getTime() - new Date(a.modified || 0).getTime();

const later = (latest: string | null, session: SessionLike): string | null => (!latest || session.modified > latest ? session.modified : latest);

/** Its sessions in order, how many there are and when the last one was. */
function summed(node: ProjectNode): ProjectNode {
  node.sessions.sort(byModified);
  let latest = node.sessions.reduce(later, null);
  let count = node.sessions.length;
  for (const track of node.tracks) {
    track.sessions.sort(byModified);
    count += track.sessions.length;
    latest = track.sessions.reduce(later, latest);
  }
  node.lastActivity = latest;
  node.sessionCount = count;
  return node;
}

const activity = (node: ProjectNode): string => (node.status === 'active' ? node.lastActivity || node.modified : node.modified);

/** Active projects first, each group by what happened last. */
function byActivity(a: ProjectNode, b: ProjectNode): number {
  if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
  return new Date(activity(b) || 0).getTime() - new Date(activity(a) || 0).getTime();
}

/**
 * Every project with its folders, tracks and sessions. Sessions come from the
 * same buildProjectsFromCache() the Sessions tab uses, so a row here is the
 * exact object the sidebar already knows how to render.
 */
export function buildProjectTree(showArchived?: boolean): { projects: ProjectNode[] } {
  const projectRows = state.db.listProjects();
  if (!projectRows.length) return { projects: [] };

  const byId = nodesById(projectRows);
  const projectIdForCwd = cwdMatcher(projectRows);
  const folders = state.buildProjectsFromCache(showArchived) || [];
  for (const folder of folders) {
    for (const session of folder.sessions || []) placeSession(session, byId, projectIdForCwd);
  }
  return { projects: [...byId.values()].map(summed).sort(byActivity) };
}
