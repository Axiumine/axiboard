// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks without a model (src/main/checks): what a branch changed that a person should look at, the tests that got
// weaker, the proof that a new test failed before, who changed a file, and two sessions on one file.

export interface BranchChange {
  /** The status letter of `git diff`: A, M, D, R, T. */
  status: string;
  path: string;
  /** Where a renamed file came from. */
  from?: string;
}

export interface BranchRisk {
  text: string;
  files: string[];
}

export type WeakeningKind = 'asserts' | 'trivial' | 'skips' | 'suppressions' | 'threshold';

export interface Weakening {
  file: string;
  kind: WeakeningKind;
  /** One sentence part: "removed 4 asserts". */
  what: string;
}

export interface BranchReport {
  /** What the branch is measured from: the ref and the short id of the commit. */
  base: { ref: string; commit: string };
  risks: BranchRisk[];
  weakened: Weakening[];
  removedTests: string[];
  /** The test files that are new or changed. */
  testFiles: string[];
  /** The change was too large to read whole. */
  isPartial: boolean;
}

/** The report of a session: which of its repositories it is of, and which it may be asked of. */
export interface SessionBranchReport extends BranchReport {
  repository: string;
  repositories: string[];
}

export type ChecksFailure = { error: string };

export interface RedProofPlan {
  /** The commands that can be run, the best first; the user says yes to one, as it is written. */
  commands: string[];
  tests: string[];
  base: string;
}

export type RedProofOutcome = 'failed-before' | 'passed-before' | 'cannot-check';

export interface RedProofResult {
  outcome: RedProofOutcome;
  reason: string;
  /** The last lines the command printed on the code of before. */
  output: string;
}

export interface FileSession {
  sessionId: string;
  title: string;
  cli: string;
  agent: { id: string; name: string } | null;
  edits: number;
  at: string;
  pullRequests: string[];
  /** Whether the session is still there to ask about. */
  canAsk: boolean;
}

export interface FileConflict {
  file: string;
  path: string;
  /** The title of the other session. */
  by: string;
  how: 'changed' | 'claimed';
}

export interface AgentChecksApi {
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
