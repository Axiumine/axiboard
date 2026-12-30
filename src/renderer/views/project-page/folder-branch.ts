// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a folder of a project is on, from what folder-git.tsx last read of git: its branch and its chip's label. A leaf
// module: the roots of the Files tabs (files-common/paths.ts) label folders with it too.
import { pathBasename } from '../projects/helpers';
import { ui } from './shell-state';
import type { ShellFolder, ShellProject } from './shell-state';

/** What get-project-git-status answers for one folder. */
export interface FolderGitState {
  git?: boolean;
  branch?: string;
  dirty?: boolean;
}

export function folderGit(project: ShellProject, folder: ShellFolder): FolderGitState | null {
  return ui().git.get(project.id)?.byPath?.[folder.path] || null;
}

export function folderBranch(project: ShellProject, folder: ShellFolder): string {
  if (folder.mode === 'worktree') return folder.branch || '';
  const g = folderGit(project, folder);
  return g?.git ? g.branch || '' : '';
}

export function folderChipLabel(project: ShellProject, folder: ShellFolder): string {
  const branch = folderBranch(project, folder);
  return branch ? `${pathBasename(folder.path)} · ${branch}` : pathBasename(folder.path);
}
