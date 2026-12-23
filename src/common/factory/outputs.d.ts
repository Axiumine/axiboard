// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each stage of the software factory answers. The agents return these as
// structured output (claude -p --json-schema, schemas in src/main/factory);
// the engine writes them into the job's files (stage-files.ts) and decides the
// next stage from them. The gate's report is the engine's own.
import type { FactoryRisk, FactorySurface, RecoveryMove } from './types';

/** A summary of 3 to 5 short bullets, for a person skimming the job. */
type Summary = string[];

export interface IntakeOutput {
  decision: 'ACCEPT' | 'NEEDS-INFO' | 'REJECT';
  risk: FactoryRisk;
  surfaces: FactorySurface[];
  /** The scope differs from what the item asked for. */
  rescoped: boolean;
  summary: Summary;
  /** ACCEPT: what will be built, and what is left out. The brief of the spec. */
  scope: string;
  why: string;
  /** NEEDS-INFO: the fewest questions that unblock the work, each answerable in a line. */
  questions: string[];
  /** NEEDS-INFO: for each question, in the same order, what the judge would answer itself, and whether that choice can be undone later. */
  assumed: { answer: string; reversible: boolean }[];
  /** ACCEPT with a smaller scope: the parts that were left out and are worth doing, each a task of its own. */
  rest: string[];
  /** Keys of open work items (from the list in the prompt) this one needs first. */
  dependsOn: string[];
}

export interface AcceptanceCriterion {
  criterion: string;
  /** How someone with only the repository checks it: a command, a page, a file. */
  verify: string;
}

export interface SpecOutput {
  title: string;
  summary: Summary;
  /** Where the work lives today, with paths. */
  context: string;
  requirements: string[];
  acceptance: AcceptanceCriterion[];
  outOfScope: string[];
  /** Calls made where the item was ambiguous, each with its reason. */
  assumptions: string[];
  /** Paths the builder is expected to change (to keep parallel jobs apart). */
  touches: string[];
}

export interface BuildOutput {
  status: 'READY' | 'BLOCKED';
  summary: Summary;
  changes: string[];
  acceptance: { criterion: string; met: boolean; evidence: string }[];
  /** The commands run and whether each passed. */
  validation: string[];
  /** What this round did, and what it did about each gate failure or review finding. */
  log: string;
  /** BLOCKED: exactly what blocks the work. */
  blocked: string;
}

export interface ReviewFinding {
  /** path:line, or the page. */
  where: string;
  problem: string;
  fix: string;
}

export interface ReviewOutput {
  verdict: 'PASS' | 'CHANGES';
  summary: Summary;
  findings: ReviewFinding[];
  notes: string[];
}

export interface ApproveOutput {
  decision: 'APPROVE' | 'ESCALATE';
  summary: Summary;
  why: string;
  acceptance: { criterion: string; met: boolean; how: string }[];
  /** ESCALATE: the one decision or check the user must give, and the files to look at; what the builder must put right when the job merges alone. */
  forHuman: string;
  /** ESCALATE: a product decision, a rule of the factory, or the quality of the change. */
  kind: 'product' | 'rule' | 'quality' | 'none';
}

/** The second opinion on a job that is about to stop. */
export interface OpinionOutput {
  move: RecoveryMove;
  why: string;
  /** What the agent that goes on does differently. */
  guidance: string;
}

/** The gate's verdict on a commit of the job branch. */
export interface GateReport {
  pass: boolean;
  exitCode: number;
  seconds: number;
  commit: string;
  /** Files under the protected paths the branch touched: changed, removed or added, a rename counted at both paths. */
  protected: string[];
  /** The branch changed the scripts of package.json. */
  scriptsChanged: boolean;
  /** The last lines of the check command's output. */
  logTail: string;
}
