// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The roots of a project's Files tabs and the path helpers its explorers share (was in project-files-view.js; used by the project Files tab, and by the sidebar's Files tab and a session's file panel).

import { pathBasename } from '../projects/helpers';
import { folderChipLabel } from '../project-page/folder-branch';

/** folderChipLabel as the roots call it (a method's parameters are compared both ways). */
type ChipLabel = { of(project: FilesProject, folder: FolderRef): string }['of'];

/**
 * What the roots call outside this module: the folder's label (the project page's) and the basename.
 * A test seam: the worlds that stub those as page globals point it at them (project-files/files-tab-world.ts).
 */
export const filesPathsCalls = {
  folderChipLabel: (project: FilesProject, folder: FolderRef): string => {
    // It reads the project's id and the folder's path, mode and branch: a files project has them.
    const label: ChipLabel = folderChipLabel;
    return label(project, folder);
  },
  pathBasename: (path: string): string => pathBasename(path),
};

export interface FolderRef {
  path: string;
  mode?: string;
  realPath?: string;
}
export interface FilesProject {
  id: string;
  name?: string;
  root: string;
  folders?: (FolderRef | null | undefined)[];
}
export interface FilesRoot {
  path: string;
  label: string;
  kind: 'project' | 'worktree' | 'folder';
  folder?: FolderRef;
}

export function filesRoots(project: FilesProject): FilesRoot[] {
  const roots: FilesRoot[] = [{ path: project.root, label: 'Project', kind: 'project' }];
  for (const folder of project.folders || []) {
    if (!folder?.path || folder.path === project.root || roots.some((r) => r.path === folder.path)) continue;
    const label = filesPathsCalls.folderChipLabel(project, folder);
    roots.push({ path: folder.path, label, kind: folder.mode === 'worktree' ? 'worktree' : 'folder', folder });
  }
  return roots;
}

/** The root of the project's tabs that holds an absolute path, the deepest one first. */
export function filesRootFor(project: FilesProject, filePath: string): string | null {
  const roots = filesRoots(project)
    .map((r) => r.path)
    .sort((a, b) => b.length - a.length);
  return roots.find((root) => filePath === root || filePath.startsWith(root + '/') || filePath.startsWith(root + '\\')) || null;
}

export function relativeIn(root: string, filePath: string): string {
  return filePath === root ? '' : filePath.slice(root.length + 1);
}

export function parentRelative(rel: string): string {
  const index = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'));
  return index < 0 ? '' : rel.slice(0, index);
}

export function entryNameOf(rel: string, root: string): string {
  return rel ? filesPathsCalls.pathBasename(rel) : filesPathsCalls.pathBasename(root);
}
