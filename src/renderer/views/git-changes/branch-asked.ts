// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes of a branch, asked for from elsewhere in the app: the Changes window of its repository opens on them, and
// one that is open already goes there. What was asked waits on this computer until that window takes it.

const ASKED = 'gitBranchAsked';

const nameOf = (projectId: string, repoPath: string): string => JSON.stringify([projectId, repoPath]);

export async function openBranch(projectId: string, repoPath: string): Promise<void> {
  try {
    localStorage.setItem(ASKED, nameOf(projectId, repoPath));
  } catch {
    // It opens on what is not committed, where the branch is one click away.
  }
  if (!(await window.api.openGitChangesWindow(projectId, repoPath))) localStorage.removeItem(ASKED);
}

/** Whether the branch of this repository was asked for: it is told once. */
export function takeAskedBranch(projectId: string, repoPath: string): boolean {
  try {
    if (localStorage.getItem(ASKED) !== nameOf(projectId, repoPath)) return false;
    localStorage.removeItem(ASKED);
    return true;
  } catch {
    return false;
  }
}
