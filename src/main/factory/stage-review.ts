// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-review.ts: the review stage: the diff of the change, then every routed reviewer in parallel, each with a review file.

import type { ReviewOutput } from '../../common/factory/outputs';
import { reviewFile } from '../../common/factory/stage-files';
import type { FactoryJob, ModelAlias, ReviewerRole, StageOutcome } from '../../common/factory/types';
import { qualityHooks } from '../agents/quality/hooks';
import { runnerOf } from './agent-run';
import { listChanges } from './change-list';
import { diffWasCut } from './diff-cut';
import type { Shots, StageRunInfo } from './engine-types';
import { killGroup } from './kill-group';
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
/** The reviewers who are given the screenshots. */
const SEES: ReadonlySet<ReviewerRole> = new Set<ReviewerRole>(['ux', 'ui']);

/** The routed reviewers of the job, with their models. */
function routed(job: FactoryJob): [ReviewerRole, ModelAlias][] {
  return Object.keys(job.reviewers)
    .flatMap((name) => ROLES.filter((known) => known === name))
    .flatMap((role) => {
      const model = job.reviewers[role];
      return model === undefined ? [] : [[role, model] as [ReviewerRole, ModelAlias]];
    });
}

interface Reviewed {
  role: ReviewerRole;
  output: ReviewOutput;
  costUsd: number;
  /** Null for a review kept from an earlier try, whose run was paid for and lost with that try. */
  run: StageRunInfo | null;
}

/** What every reviewer of the round shares: the kill hook and, for a cut diff, the files that changed. */
interface Shared {
  hook: RunHook;
  cutFiles?: string[];
  /** For the reviewers who look at screens. */
  shots?: Shots;
}

/** The reviews of a commit that came back, by reviewer: a review stage that failed for one of them asks only that one again. */
interface KeptReviews {
  key: string;
  reviews: Map<ReviewerRole, Reviewed>;
}

/** The reviews kept of each job (one round of it at a time), until its review stage ends well. */
type Keeper = Map<string, KeptReviews>;

/** The reviews of this round and this commit that an earlier try of the stage left. */
function keptFor(keeper: Keeper, job: FactoryJob, commit: string): Map<ReviewerRole, Reviewed> {
  const id = `${job.projectId}\0${job.id}`;
  const key = `${job.round}\0${commit}`;
  const kept = keeper.get(id);
  if (kept?.key === key) return kept.reviews;
  const fresh = new Map<ReviewerRole, Reviewed>();
  keeper.set(id, { key, reviews: fresh });
  return fresh;
}

/** A review that is there already, at no cost now, or a new one, kept once it comes back. */
async function reviewOrKept(kept: Map<ReviewerRole, Reviewed>, role: ReviewerRole, run: () => Promise<Reviewed>): Promise<Reviewed> {
  const before = kept.get(role);
  if (before !== undefined) return { ...before, costUsd: 0, run: null };
  const review = await run();
  kept.set(role, review);
  return review;
}

/** One reviewer: runs it and writes its review file. */
async function reviewOne(deps: StageDeps, job: FactoryJob, [role, model]: [ReviewerRole, ModelAlias], { hook, shots, ...extras }: Shared): Promise<Reviewed> {
  const feedback = latestFeedback(deps.files.list(job.projectId, job.id));
  const run = await runStage<ReviewOutput>(
    deps,
    job,
    {
      name: `review-${role}`,
      log: `round-${job.round}/review-${role}.log`,
      mode: 'judge',
      cwd: worktreeOf(job),
      // With the instructions of the agent the user added to this reviewer, when there is one (agents/quality/).
      prompt: reviewPrompt(await promptContext(deps, job, { feedback, role, provider: providerOf(deps, job, 'review', hook), ...extras, ...(shots === undefined || !SEES.has(role) ? {} : { shots }) })) + qualityHooks.factoryText(job.projectId, role),
      ...runnerOf(deps.settings(job.projectId), 'review', model, hook.instead),
      effort: 'medium',
      schema: REVIEW_SCHEMA,
      budgetUsd: deps.settings(job.projectId).budgets.judgeUsd,
      timeoutMs: JUDGE_TIMEOUT_MS,
    },
    hook,
  );
  deps.files.write(job.projectId, job.id, `round-${job.round}/review-${role}.md`, reviewFile(role, run.output));
  return { role, output: run.output, costUsd: run.costUsd, run: run.run };
}

/** A reviewer's run that failed: what was thrown can be anything. */
interface Rejected {
  status: 'rejected';
  reason: unknown;
}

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
    runs: reviews.flatMap((review) => (review.run === null ? [] : [review.run])),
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

/** The review of the round: the diff of the branch against its base, then the reviewers side by side; a review an earlier try left is not asked again. */
async function runReview(deps: StageDeps, job: FactoryJob, { shots, ...hook }: RunHook & { shots?: Shots }, keeper: Keeper): Promise<ReviewResult> {
  const cut = await writePatch(deps, job);
  const kept = keptFor(keeper, job, await deps.gitOps.head(worktreeOf(job)));
  const group = killGroup();
  hook.onKill?.(group.killAll);
  const settled = await Promise.allSettled(routed(job).map((reviewer) => reviewOrKept(kept, reviewer[0], () => reviewOne(deps, job, reviewer, { ...cut, ...(shots === undefined ? {} : { shots }), hook: { ...hook, onKill: group.add } }))));
  const result = collect(settled);
  keeper.delete(`${job.projectId}\0${job.id}`);
  return result;
}

export { runReview, writePatch };
export type { Keeper };
