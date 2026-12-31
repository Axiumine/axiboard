// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of the trials of the agents (the desktop's src/main/agents/trials/ipc.ts). The cases, runs and results
// are the types of shared/src/agent-trials.ts.

export type TrialAnswer<T> = T | { error: string };

export type TrialDone = TrialAnswer<{ ok: true }>;

/** Where a case made from a rejected commit or a closed pull request starts. */
export interface TrialDraftRequest {
  projectId: string;
  folder: string;
  /** The commit or branch whose work was turned down. */
  head: string;
  /** The branch it was meant for; without it the case starts from the parent of `head`. */
  base?: string;
  title: string;
}
