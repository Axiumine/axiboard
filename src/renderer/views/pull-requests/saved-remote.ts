// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote chosen for each repository in the Pull Requests view, kept in localStorage.

export function prRemotesKey(projectId: string): string {
  return `pullRequests.remotes.${projectId}`;
}

export function prSavedRemote(projectId: string, path: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(prRemotesKey(projectId)) || '{}') as Record<string, unknown>;
    return typeof saved[path] === 'string' ? saved[path] : null;
  } catch { return null; }
}

export function prSaveRemote(projectId: string, path: string, remote: string): void {
  try {
    const saved = JSON.parse(localStorage.getItem(prRemotesKey(projectId)) || '{}') as Record<string, unknown>;
    saved[path] = remote;
    localStorage.setItem(prRemotesKey(projectId), JSON.stringify(saved));
  } catch { /* storage refused */ }
}
