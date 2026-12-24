// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project helpers (helpers.ts) and the shell's reload of the lists (app/shell/projects.ts) do to a project
// tree. Each is given the tree and what it reads, so the shell does not import the Projects view for them.
import type { PProject, PSession, ProjectTree } from './types';

// Both trees must reference the same session objects as the Sessions tab, so
// a pin, rename or exit changes every view at once.
export function dedupTree(tree: ProjectTree | null | undefined, sessionMap: Map<string, PSession>): void {
  for (const project of tree?.projects || []) {
    const lists = [project.sessions, ...(project.tracks || []).map((t) => t.sessions)];
    for (const list of lists) {
      for (const [i, s] of list.entries()) {
        const known = sessionMap.get(s.sessionId);
        if (known) {
          list[i] = Object.assign(known, s);
        } else {
          sessionMap.set(s.sessionId, s);
        }
      }
    }
  }
}

/** The list of the project a session is shown in: its track's, else the project's own. */
function listOf(project: PProject, session: PSession): PSession[] {
  const track = session.trackId ? (project.tracks || []).find((t) => t.id === session.trackId) : null;
  return track ? track.sessions : project.sessions;
}

/** A just-launched session has no transcript yet; show it under its project now. */
export function injectPendingIntoTree(session: PSession | null | undefined, trees: ReadonlyArray<ProjectTree | null | undefined>): void {
  if (!session?.projectId) return;
  for (const tree of trees) {
    const project = (tree?.projects || []).find((p) => p.id === session.projectId);
    if (!project) continue;
    const list = listOf(project, session);
    if (!list.some((s) => s.sessionId === session.sessionId)) list.unshift(session);
  }
}

/** Every path the task runner should know about for the tree's projects. */
export function treeTaskPaths(tree: ProjectTree | null | undefined): string[] {
  const paths = new Set<string>();
  for (const project of tree?.projects || []) {
    paths.add(project.root);
    for (const folder of project.folders || []) paths.add(folder.path);
  }
  return [...paths];
}
