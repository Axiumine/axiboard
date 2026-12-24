// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run the user asked to see from elsewhere (a row of the project's Overview): its page is where the Actions view opens
// (mount.tsx, turnToPage), and says why when GitHub has no such run any more. Then who asked hears of it.
import { Wanted } from '../../git-workspace/wanted';

export const wantedRuns = new Wanted<{ runId: number; onGone: () => void }>();

/** The page of a run was read, or could not be: `code` says why. */
export function wasRunRead(projectId: string, repoPath: string, { runId, code }: { runId: number | string; code: string | null }): void {
  if (wantedRuns.of(projectId, repoPath)?.runId !== Number(runId)) return;
  const wanted = wantedRuns.take(projectId, repoPath);
  if (code === 'not-found') wanted?.onGone();
}
