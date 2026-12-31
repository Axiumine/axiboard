// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of the agents and the results of their versions (src/main/agents/trials/ipc.ts).

import type { TrialCaseDraft, TrialOverview, TrialPlan, VersionResults } from '../../../shared/src/agent-trials';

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

export interface AgentTrialsApi {
  getAgentTrials(id: string): Promise<TrialAnswer<TrialOverview>>;
  /** The project's own folder and its attached ones. */
  getAgentTrialFolders(projectId: string): Promise<TrialAnswer<string[]>>;
  saveAgentTrial(id: string, draft: TrialCaseDraft): Promise<TrialDone>;
  removeAgentTrial(caseId: string): Promise<TrialDone>;
  /** A case filled in from work that was turned down; nothing is saved. */
  draftAgentTrial(request: TrialDraftRequest): Promise<TrialAnswer<TrialCaseDraft>>;
  planAgentTrials(id: string): Promise<TrialAnswer<TrialPlan>>;
  startAgentTrials(id: string): Promise<TrialDone>;
  /** Stops the run or the calibration that goes on. */
  stopAgentTrials(): Promise<TrialDone>;
  /** Adopt keeps the newer version, discard the older one. */
  decideAgentTrials(id: string, adopt: boolean): Promise<TrialDone>;
  /** Try it first: the text waits as a proposal and is not used until accepted. */
  proposeAgentInstructions(id: string, instructions: string): Promise<TrialDone>;
  decideAgentProposal(id: string, accept: boolean): Promise<TrialDone>;
  planAgentCalibration(id: string, projectId: string, folder: string): Promise<TrialAnswer<{ cli: string; model: string; questions: number }>>;
  startAgentCalibration(id: string, projectId: string, folder: string): Promise<TrialDone>;
  getAgentResults(id: string): Promise<TrialAnswer<VersionResults[]>>;
}
