// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks without a model (src/main/checks): what a branch changed that a person should look at, the tests that got
// weaker, the proof that a new test failed before, who changed a file, and two sessions on one file.

import type { BranchDiffApi } from './branch-diff-api';
import type { DiffCommentsApi } from './diff-comments-api';
import type { SessionBranchReport, ChecksFailure, RedProofPlan, RedProofResult, FileSession, FileConflict } from '../../../shared/src/remote/dto-agents-checks';
export type { BranchChange, BranchRisk, WeakeningKind, Weakening, BranchReport, SessionBranchReport, ChecksFailure, RedProofPlan, RedProofResult, FileSession, FileConflict } from '../../../shared/src/remote/dto-agents-checks';

export interface AgentChecksApi extends DiffCommentsApi, BranchDiffApi {
  getBranchReport(sessionId: string, repository?: string): Promise<SessionBranchReport | ChecksFailure>;
  /** The findings as a draft: typed in the session's terminal with no Enter, or given back for its Chat or the clipboard. */
  draftBranchFindings(sessionId: string, how: 'type' | 'draft' | 'copy', repository?: string): Promise<{ ok: true; text: string } | ChecksFailure>;
  prepareRedProof(sessionId: string, repository?: string): Promise<RedProofPlan | ChecksFailure>;
  runRedProof(sessionId: string, command: string, repository?: string): Promise<RedProofResult | ChecksFailure>;
  cancelRedProof(): Promise<{ ok: true }>;
  getFileSessions(filePath: string): Promise<FileSession[] | ChecksFailure>;
  /** For each agent, how many of its sessions changed a file this session changed. */
  getAgentExperience(sessionId: string): Promise<Record<string, number> | ChecksFailure>;
  /** By session id: the files another running session changed or claimed too. */
  getFileConflicts(): Promise<Record<string, FileConflict[]> | ChecksFailure>;
}
