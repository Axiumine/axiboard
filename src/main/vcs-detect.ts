// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// vcs-detect.ts — which version controls a project has, so its page shows the Git tab, the Mercurial tab, both or neither.
//
// The project folder counts only with a repository of its own (as projects.ts reads it). An attached folder
// counts when it is inside a repository or has one in it. Only entries are looked at: no program is run.

import path from 'path';
import { hgRootOf } from './hg-status';
import { findNestedRepos, hasGitEntry } from './repo-nested';

export interface ProjectVcs {
  git: boolean;
  hg: boolean;
}

/** Whether `dir` or a folder above it has a .git entry. */
function inGitRepo(dir: string): boolean {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (hasGitEntry(at)) return true;
    if (path.dirname(at) === at) return false;
  }
}

/** Whether `dir` is a Mercurial repository of its own. */
const isHgRoot = (dir: string): boolean => hgRootOf(dir) === path.resolve(dir);

function folderHasGit(dir: string): boolean {
  return inGitRepo(dir) || findNestedRepos(dir).length > 0;
}

function folderHasHg(dir: string): boolean {
  return hgRootOf(dir) !== null || findNestedRepos(dir, isHgRoot).length > 0;
}

/** The version controls of a project: its folder `root` and the attached `folders`. */
function detectVcs(root: string | null | undefined, folders: readonly { path: string }[]): ProjectVcs {
  const own = typeof root === 'string' && path.isAbsolute(root) ? root : null;
  return {
    git: (own !== null && hasGitEntry(own)) || folders.some((folder) => folderHasGit(folder.path)),
    hg: (own !== null && isHgRoot(own)) || folders.some((folder) => folderHasHg(folder.path)),
  };
}

export { detectVcs, isHgRoot, inGitRepo };
