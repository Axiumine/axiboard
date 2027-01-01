// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New project's folders: what Create will make of them, and what it sends for each.
//
// Shared with the phone app and Axiboard Server (@axiboard/shared): no DOM, no Node.
import { baseName } from './computer-path';
import { projectSlug } from './project-slug';

/** A folder of New project as far as this reads it. `mode` is null until it is known. */
type PreviewFolder = {
  path: string;
  mode: 'in-place' | 'worktree' | null;
  branch: string;
  copyEnv: readonly string[];
  git?: { git?: boolean } | null | undefined;
};

type CreatePreview = {
  /** The project's own folder, under the computer's projects folder. */
  folder: string;
  worktrees: { path: string; dir: string; branch: string; env: string[] }[];
  inPlace: string[];
};

/** Folder names made distinct whatever the case, as the computer makes them: the second "core" is "core-2". */
function distinct(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    let n = 1;
    while (used.has(candidate.toLowerCase())) {
      n += 1;
      candidate = `${name}-${n}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** What Create will make, from the form as it is. A repository still to decide about is left out until it is. */
function createPreview(name: string, folders: readonly PreviewFolder[], sharedBranch: boolean, branch: string): CreatePreview {
  const slug = projectSlug(name);
  const made = folders.filter((folder) => folder.mode === 'worktree');
  const dirs = distinct(made.map((folder) => baseName(folder.path)));
  return {
    folder: slug,
    worktrees: made.map((folder, i) => ({ path: folder.path, dir: String(dirs[i]), branch: (sharedBranch ? branch : folder.branch).trim() || slug, env: [...folder.copyEnv] })),
    inPlace: folders.filter((folder) => folder.mode === 'in-place' || (folder.mode === null && folder.git?.git !== true)).map((folder) => folder.path),
  };
}

/** What Create sends for the folders: a branch only for a worktree that names its own. */
function folderSpecs(folders: readonly PreviewFolder[], sharedBranch: boolean): { path: string; mode: 'in-place' | 'worktree'; branch: string; copyEnv: string[] }[] {
  return folders.map((folder) => ({
    path: folder.path,
    mode: folder.mode ?? 'in-place',
    branch: folder.mode === 'worktree' && !sharedBranch ? folder.branch.trim() : '',
    copyEnv: folder.mode === 'worktree' ? [...folder.copyEnv] : [],
  }));
}

export { createPreview, folderSpecs };
export type { PreviewFolder };
