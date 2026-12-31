// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks without a model (the desktop's src/main/checks).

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
