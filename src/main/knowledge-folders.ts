// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of the Node Knowledge tab (knowledge.ts): a project's folders, those of every project, and which
// of them have a graph.

import fs from 'node:fs';
import path from 'node:path';
import { deps } from './knowledge-state';
import { saveSettings, settingsFor } from './knowledge-settings';
import type { FolderEntry, FolderRow, ProjectRow } from './knowledge-types';

// The project folder's mode in the tab's folder list (an attached folder is 'in-place' or 'worktree').
export const PROJECT_MODE = 'project';

export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  if (path.resolve(a) === path.resolve(b)) return true;
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

export function realOrResolved(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** child is strictly inside parent (both as given, resolved). */
export function isInsidePath(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The project folder as one of the tab's folders, or null for a project without one. */
export function projectFolder(projectId: string, project: ProjectRow | null | undefined = deps.db.getProject(projectId)): FolderRow | null {
  const root = project?.root;
  if (typeof root !== 'string' || !path.isAbsolute(root)) return null;
  const attached = deps.db.listProjectFolders(projectId).find((f) => path.resolve(f.path) === path.resolve(root));
  // A project folder also attached keeps its row's path, under which its settings are kept.
  return { path: attached ? attached.path : root, mode: PROJECT_MODE, sourcePath: null, branch: null, attached: !!attached };
}

/** The tab's folders: the project folder first, then the attached ones in their order. */
export function knowledgeFolders(projectId: string): FolderRow[] {
  const project = deps.db.getProject(projectId);
  const attached = deps.db.listProjectFolders(projectId);
  const root = projectFolder(projectId, project);
  if (!root) return attached;
  return [root, ...attached.filter((f) => f.path !== root.path)];
}

export function requireFolder(projectId: string, folderPath: unknown): FolderRow {
  if (typeof folderPath !== 'string' || !path.isAbsolute(folderPath)) throw new Error("Pick one of the project's folders");
  const root = projectFolder(projectId);
  if (root && root.path === folderPath) return root;
  return deps.projects.requireAttachedFolder(projectId, folderPath);
}

export function folderRow(projectId: string, folderPath: string): FolderRow | null {
  return knowledgeFolders(projectId).find((f) => f.path === folderPath) || null;
}

/** A worktree of a repository whose main checkout the project has too: a second copy of the same code. */
export function isCopy(projectId: string, folder: FolderRow | null | undefined): boolean {
  if (!folder || folder.mode !== 'worktree' || !folder.sourcePath) return false;
  return deps.db.listProjectFolders(projectId).some((f) => f.path !== folder.path && samePath(f.path, folder.sourcePath));
}

export function changed(projectId: string | null, folderPath: string | null, reason: string): void {
  deps.emit('knowledge-changed', { projectId, folderPath, reason });
}

/** The folders of the other projects that have the code graph on. */
export function foldersWithGraph(projectId: string): string[] {
  return deps.db
    .listProjects()
    .filter((p) => p.id !== projectId && settingsFor(p.id).enabled)
    .flatMap((p) => knowledgeFolders(p.id).map((f) => f.path));
}

/** Projects that have this folder among the tab's folders (attached, or as their project folder). */
export function projectsWithFolder(folderPath: string): string[] {
  return deps.db
    .listProjects()
    .filter((p) => knowledgeFolders(p.id).some((f) => f.path === folderPath))
    .map((p) => p.id);
}

/** Record whether CBM has a graph of the folder, in every project that has it attached, and say so where that is news: a graph can be made or deleted outside the app. */
export function markIndexed(folderPath: string, on: boolean): void {
  for (const id of projectsWithFolder(folderPath)) {
    const s = settingsFor(id);
    if (Object.hasOwn(s.indexed, folderPath) === on) continue;
    if (on) s.indexed[folderPath] = true;
    else Reflect.deleteProperty(s.indexed, folderPath);
    saveSettings(id, s);
    changed(id, folderPath, 'graph');
  }
}

/** Every folder of the tab in every project, by path: { projectIds, indexed }. */
export function allKnowledgeFolders(): Map<string, FolderEntry> {
  const out = new Map<string, FolderEntry>();
  for (const project of deps.db.listProjects()) {
    const s = settingsFor(project.id);
    for (const f of knowledgeFolders(project.id)) {
      const entry = out.get(f.path) || { path: f.path, mode: f.mode, projectIds: [], indexed: false };
      entry.projectIds.push(project.id);
      if (s.indexed[f.path]) entry.indexed = true;
      out.set(f.path, entry);
    }
  }
  return out;
}
