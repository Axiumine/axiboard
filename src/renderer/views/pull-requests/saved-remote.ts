// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitHub remote chosen for each repository, one for the Pull Requests, Issues and Actions views (git-workspace/chosen-remotes.ts).
import { chooseRemote, chosenRemote } from '../git-workspace/chosen-remotes';

export { prRemotesKey } from '../git-workspace/chosen-remotes';

export function prSavedRemote(projectId: string, path: string): string | null {
  return chosenRemote('github', projectId, path);
}

export function prSaveRemote(projectId: string, path: string, remote: string): void {
  chooseRemote({ projectId, service: 'github', path, remote });
}
