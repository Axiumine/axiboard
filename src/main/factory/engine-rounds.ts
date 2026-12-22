// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rounds the engine gives by itself, besides those the reviewers ask for: what it found is written like a review whose
// verdict is CHANGES, because the builder reads every one of those of the last round. A conflict with another branch, or checks
// that fail once the base branch came in, get at most two such rounds for a job: then a person looks.
import type { ReviewFinding } from '../../common/factory/outputs';
import { reviewFile } from '../../common/factory/stage-files';
import type { FactoryJob, JobRecovery } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { currentJob } from './engine-core';

/** The rounds a job may spend on what comes from outside its own work: a conflict, or checks that fail with the base branch in. */
const MAX_MERGE_ROUNDS = 2;

/** What a job remembers of its recoveries, with `patch` in: always from the job as the store has it. */
function recovered(ctx: EngineCtx, job: FactoryJob, patch: JobRecovery): { recovery: JobRecovery } {
  return { recovery: { ...currentJob(ctx, job).recovery, ...patch } };
}

/** The rounds the job already spent on that. */
const mergeRoundsOf = (ctx: EngineCtx, job: FactoryJob): number => currentJob(ctx, job).recovery?.mergeRounds ?? 0;

/** Whether the job still has a round for a conflict, or for checks that fail with the base branch in. */
const hasMergeRound = (ctx: EngineCtx, job: FactoryJob): boolean => mergeRoundsOf(ctx, job) < MAX_MERGE_ROUNDS;

/** One of those rounds, counted. */
function mergeRoundTaken(ctx: EngineCtx, job: FactoryJob): { recovery: JobRecovery } {
  return recovered(ctx, job, { mergeRounds: mergeRoundsOf(ctx, job) + 1 });
}

/** What the builder has to put right in its next round, as a review of this round by `name` (`merge`, `approver`). */
function writeFindings(ctx: EngineCtx, job: FactoryJob, name: string, found: { summary: string; findings: ReviewFinding[] }): void {
  const text = reviewFile(name, { verdict: 'CHANGES', summary: [found.summary], findings: found.findings, notes: [] });
  ctx.deps.files.write(job.projectId, job.id, `round-${job.round}/review-${name}.md`, text);
}

/** A merge that conflicts: git's words go to a file of the job, and the question is a sentence of the engine. */
function conflictQuestion(ctx: EngineCtx, job: FactoryJob, conflict: string): string {
  ctx.deps.files.write(job.projectId, job.id, 'merge-conflict.log', `${conflict}\n`);
  return `Merging ${job.baseBranch} into the branch has conflicts. The details are in merge-conflict.log.`;
}

/** The files of a merge of the base branch that was left open, as what the builder has to put right. */
function conflictFindings(job: FactoryJob, files: string[]): { summary: string; findings: ReviewFinding[] } {
  return {
    summary: `${job.baseBranch} changed the same lines as this branch: the merge is open in the worktree, and these files have conflicts.`,
    findings: files.map((where) => ({ where, problem: `Conflict with ${job.baseBranch}.`, fix: 'Keep what both sides mean, then finish the merge.' })),
  };
}

export { conflictFindings, conflictQuestion, hasMergeRound, mergeRoundTaken, recovered, writeFindings };
