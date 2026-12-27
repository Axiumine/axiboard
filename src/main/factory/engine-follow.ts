// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-follow.ts: what happens on a pull request while it waits for a person (the rule `followPrs`). Checks that fail on it and not on the
// base branch, and what reviewers who can write to the repository ask for, become a round of the builder, three at most for a job. The same
// checks failing again after such a round are left to the person: another one would not help.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { ReviewFinding } from '../../common/factory/outputs';
import { extraRound } from '../../common/factory/transitions';
import type { FactoryJob } from '../../common/factory/types';
import { failedChecks } from './engine-checks';
import type { EngineCtx } from './engine-core';
import { apply, currentJob, treeOf } from './engine-core';
import { recovered, writeFindings } from './engine-rounds';
import type { PrComment } from './github-feedback';

const MAX_FOLLOW_ROUNDS = 3;
/** A reviewer who just wrote may be writing more: what they ask for is read once they are quiet for this long. */
const QUIET_MS = 5 * 60_000;
const COMMENT_CHARS = 4000;

interface Asked {
  findings: ReviewFinding[];
  /** The names of the checks that fail, to tell the same failure when it comes back. */
  checks: string;
}

/** What was written before this was there for the last build to read. */
function readUntil(job: FactoryJob): string {
  return job.recovery?.follow?.at ?? job.stages?.findLast((span) => span.stage === 'build')?.startedAt ?? job.createdAt;
}

/** The comments the job has not had yet, by people who can write to the repository. */
async function newComments(ctx: EngineCtx, job: FactoryJob, repo: string, n: number): Promise<PrComment[]> {
  const { github } = ctx.deps;
  const since = Date.parse(readUntil(job));
  const comments = (await github.prFeedback(repo, n)).filter(({ at }) => Date.parse(at) > since);
  const writers = new Set<string>();
  for (const author of new Set(comments.map((one) => one.author))) if (author !== '' && (await github.canWrite(repo, author))) writers.add(author);
  return comments.filter(({ author }) => writers.has(author));
}

/** The checks that fail on the commit of the job, unless they are the ones its last such round was for. */
async function brokenChecks(ctx: EngineCtx, job: FactoryJob, repo: string, n: number): Promise<Asked> {
  const none: Asked = { findings: [], checks: job.recovery?.follow?.checks ?? '' };
  const found = await ctx.deps.github.prChecks(repo, n);
  const checks = found.failed
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b, 'en'))
    .join('\n');
  if (found.state !== 'fail' || checks === none.checks || found.commit !== (await ctx.deps.gitOps.head(treeOf(job)))) return none;
  const problem = await failedChecks(ctx, job, repo, found.failed);
  return problem === null ? none : { findings: problem.mend.findings, checks };
}

function mayFollow(ctx: EngineCtx, job: FactoryJob): boolean {
  const settings = ctx.deps.store.settings(job.projectId);
  return job.stage === 'pr-ready' && job.worktree !== undefined && settings.paused !== true && rulesOf(settings).followPrs && (job.recovery?.follow?.rounds ?? 0) < MAX_FOLLOW_ROUNDS;
}

const askedFor = ({ where, body }: PrComment): ReviewFinding => ({ where: where || 'The whole change', problem: body.slice(0, COMMENT_CHARS), fix: 'Do what the reviewer asks for. When it is a question, make the code or its comments answer it.' });

/** What the builder is given another round for. */
function takeUp(ctx: EngineCtx, job: FactoryJob, at: string, { broken, comments }: { broken: Asked; comments: PrComment[] }): void {
  const why = [...(broken.findings.length > 0 ? ['its checks fail'] : []), ...(comments.length > 0 ? ['a reviewer asked for changes'] : [])].join(', and ');
  writeFindings(ctx, job, 'pull-request', { summary: `On the pull request: ${why}.`, findings: [...broken.findings, ...comments.map(askedFor)] });
  const follow = { rounds: (job.recovery?.follow?.rounds ?? 0) + 1, at, checks: broken.checks };
  apply(ctx, job, { kind: 'recovered', t: extraRound(job), patch: recovered(ctx, job, { follow }), data: { move: 'follow', why }, silent: true });
}

/** Gives a job whose pull request is ready another round when its checks fail, or a reviewer asked for changes. */
async function followPr(ctx: EngineCtx, job: FactoryJob, repo: string, n: number): Promise<void> {
  if (!mayFollow(ctx, job)) return;
  const at = ctx.deps.now();
  const comments = await newComments(ctx, job, repo, n);
  if (comments.some((one) => at.getTime() - Date.parse(one.at) < QUIET_MS)) return;
  const broken = await brokenChecks(ctx, job, repo, n);
  // A person may have moved the job while GitHub was read.
  if (broken.findings.length + comments.length > 0 && currentJob(ctx, job).updatedAt === job.updatedAt) takeUp(ctx, job, at.toISOString(), { broken, comments });
}

export { followPr };
