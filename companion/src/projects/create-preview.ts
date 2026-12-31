// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { baseName } from '@/files/computer-path';
import { projectSlug } from '@axiboard/shared/project-slug';
import type { NewFolder } from './new-project';

export type CreatePreview = {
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
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${name}-${n}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** What Create will make, from the form as it is. A repository still to decide about is left out until it is. */
export function createPreview(name: string, folders: readonly NewFolder[], sharedBranch: boolean, branch: string): CreatePreview {
  const slug = projectSlug(name);
  const made = folders.filter((folder) => folder.mode === 'worktree');
  const dirs = distinct(made.map((folder) => baseName(folder.path)));
  return {
    folder: slug,
    worktrees: made.map((folder, i) => ({ path: folder.path, dir: dirs[i] as string, branch: (sharedBranch ? branch : folder.branch).trim() || slug, env: folder.copyEnv })),
    inPlace: folders.filter((folder) => folder.mode === 'in-place' || (folder.mode === null && folder.git?.git !== true)).map((folder) => folder.path),
  };
}
