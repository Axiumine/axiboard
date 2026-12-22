// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-review.ts: the review stage: the diff of the change, then every routed reviewer in parallel, each with a review file.

import type { ReviewOutput } from '../../common/factory/outputs';
import { reviewFile } from '../../common/factory/stage-files';
import type { FactoryJob, ModelAlias, ReviewerRole, StageOutcome } from '../../common/factory/types';
import { stageProvider } from './agent-run';
import { listChanges } from './change-list';
import { diffWasCut } from './diff-cut';
import type { StageRunInfo } from './engine-types';
import { reviewPrompt } from './prompts';
import { REVIEW_SCHEMA } from './schemas';
import { latestFeedback } from './stage-build';
import { JUDGE_TIMEOUT_MS, costOf, folderSettings, promptContext, providerOf, runStage, worktreeOf } from './stage-run';
import type { RunHook, StageDeps } from './stage-run';

/** The diff the reviewers read is cut here. */
const DIFF_CAP_BYTES = 400 * 1024;

type Reviews = Partial<Record<ReviewerRole, ReviewOutput>>;

interface ReviewResult {
  outcome: StageOutcome;
  outputs: Reviews;
  costUsd: number;
  runs: StageRunInfo[];
}

const ROLES: readonly ReviewerRole[] = ['code', 'security', 'ux', 'ui'];

/** The routed reviewers of the job, with their models. */
function routed(job: FactoryJob): [ReviewerRole, ModelAlias][] {
  return Object.keys(job.reviewers).flatMap((name) => ROLES.filter((known) => known === name)).flatMap((role) => {
    const model = job.reviewers[role];
    return model === undefined ? [] : [[role, model] as [ReviewerRole, ModelAlias]];
  });
}

interface Reviewed {
  role: ReviewerRole;
  output: ReviewOutput;
  costUsd: number;
  run: StageRunInfo;
}

/** What every reviewer of the round shares: the kill hook and, for a cut diff, the files that changed. */
interface Shared {
  hook: RunHook;
  cutFiles?: string[];
}

/** One reviewer: runs it and writes its review file. */
async function reviewOne(deps: StageDeps, job: FactoryJob, [role, model]: [ReviewerRole, ModelAlias], { hook, ...extras }: Shared): Promise<Reviewed> {
  const feedback = latestFeedback(deps.files.list(job.projectId, job.id));
  const run = await runStage<ReviewOutput>(deps, job, {
    name: `review-${role}`,
    log: `round-${job.round}/review-${role}.log`,
    mode: 'judge',
    cwd: worktreeOf(job),
    prompt: reviewPrompt(await promptContext(deps, job, { feedback, role, provider: providerOf(deps, job, 'review'), ...extras })),
    ...stageProvider(deps.settings(job.projectId), 'review', model),
    effort: 'medium',
    schema: REVIEW_SCHEMA,
    budgetUsd: deps.settings(job.projectId).budgets.judgeUsd,
    timeoutMs: JUDGE_TIMEOUT_MS,
  }, hook);
  deps.files.write(job.projectId, job.id, `round-${job.round}/review-${role}.md`, reviewFile(role, run.output));
  return { role, output: run.output, costUsd: run.costUsd, run: run.run };
}

/** A reviewer's run that failed: what was thrown can be anything. */
interface Rejected { status: 'rejected'; reason: unknown }

/** The reviews that came back, or the first failure among the reviewers, with the cost of every run in it. */
function collect(settled: (PromiseFulfilledResult<Reviewed> | Rejected)[]): ReviewResult {
  const costUsd = settled.reduce((sum, run) => sum + (run.status === 'fulfilled' ? run.value.costUsd : costOf(run.reason)), 0);
  const failed = settled.find((run): run is Rejected => run.status === 'rejected');
  if (failed) throw Object.assign(failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason)), { costUsd });
  const reviews = settled.filter((run): run is PromiseFulfilledResult<Reviewed> => run.status === 'fulfilled').map((run) => run.value);
  return {
    outcome: { stage: 'review', changes: reviews.filter((review) => review.output.verdict === 'CHANGES').map((review) => review.role) },
    outputs: Object.fromEntries(reviews.map((review) => [review.role, review.output])),
    costUsd,
    runs: reviews.map((review) => review.run),
  };
}

/** The kill functions of the reviewers, which register as they start: one that registers after the group was killed is killed at once. */
function killGroup(): { add: (kill: () => void) => void; killAll: () => void } {
  const kills: (() => void)[] = [];
  let killed = false;
  return {
    add: (kill) => { if (killed) kill(); else kills.push(kill); },
    killAll: () => { killed = true; for (const kill of kills) kill(); },
  };
}

/**
 * Writes diff.patch of the round: every changed file, then the diff, without the content of secrets and (unless the folder
 * says otherwise) of lock files. Says, for a diff that was cut, what the reviewers are told: the same list.
 */
async function writePatch(deps: StageDeps, job: FactoryJob): Promise<{ cutFiles?: string[] }> {
  const worktree = worktreeOf(job);
  const base = await deps.baseRef(job);
  const lockFiles = folderSettings(deps.settings(job.projectId), job).leaveLockFilesOut !== false;
  const { lines, without, head } = listChanges(await deps.gitOps.changes(worktree, base), lockFiles);
  const diff = await deps.gitOps.diff(worktree, base, { maxBytes: DIFF_CAP_BYTES, without });
  deps.files.write(job.projectId, job.id, `round-${job.round}/diff.patch`, `${head}${diff}`);
  return diffWasCut(diff) ? { cutFiles: lines } : {};
}

/** The review of the round: the diff of the branch against its base, then the reviewers side by side. */
async function runReview(deps: StageDeps, job: FactoryJob, hook: RunHook): Promise<ReviewResult> {
  const cut = await writePatch(deps, job);
  const group = killGroup();
  hook.onKill?.(group.killAll);
  const settled = await Promise.allSettled(routed(job).map((reviewer) => reviewOne(deps, job, reviewer, { ...cut, hook: { onKill: group.add } })));
  return collect(settled);
}

export { runReview, writePatch };
