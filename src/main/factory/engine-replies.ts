// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answer to the question of an issue, given on GitHub: the intake asks on the issue as well as in the tab, and a
// comment of a person who can write to the repository, posted after the question, answers it like a reply typed in the
// tab. The job goes back to intake with those comments as the answer, quoted data like any other. The engine looks at most
// once a minute for each job (`repliesDue`), and never at its own question.
import { ACTION_LIMITS } from '../../common/factory/action-limits';
import type { FactoryJob } from '../../common/factory/types';
import { answerFromIssue } from './engine-actions';
import type { EngineCtx } from './engine-core';
import { apply, guard, jobKey } from './engine-core';
import { recovered } from './engine-rounds';
import { questionComment } from './engine-text';

const REPLY_MS = 60_000;

interface IssueComment {
  author: string;
  body: string;
  createdAt: string;
}

/** The stages where an answer that comes late can still change what was built. */
const LATE: ReadonlySet<string> = new Set(['pr-ready', 'needs-human']);

/** Whether the job went on without an answer, and now waits for a person: an answer on the issue is feedback. */
const takesLate = (job: FactoryJob): boolean => job.recovery?.assumed !== undefined && LATE.has(job.stage) && job.worktree !== undefined;

/** When the job started to wait for its answer (the question is posted just after), or went on without one. */
function waitingSince(job: FactoryJob): string {
  if (job.stage !== 'needs-info') return String(job.recovery?.assumed?.at);
  const spans = job.stages ?? [];
  return spans.findLast((span) => span.stage === 'needs-info')?.startedAt ?? job.updatedAt;
}

/** The comments after the question that are not the question itself, by people who can write to the repository, as one answer. */
async function replyTo(ctx: EngineCtx, job: FactoryJob, repo: string): Promise<string> {
  const { github } = ctx.deps;
  const since = waitingSince(job);
  const asked = questionComment(String(job.question)).trim();
  const writers = new Map<string, boolean>();
  const kept: string[] = [];
  const comments: IssueComment[] = await github.issueComments(repo, Number(job.item.id));
  for (const comment of comments) {
    const text = comment.body.trim();
    if (comment.createdAt <= since || text === '' || text === asked || comment.author === '') continue;
    if (!writers.has(comment.author)) writers.set(comment.author, await github.canWrite(repo, comment.author));
    if (writers.get(comment.author) === true) kept.push(text);
  }
  return kept.join('\n\n').slice(0, ACTION_LIMITS.text);
}

async function readReply(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null) return;
  const reply = await replyTo(ctx, job, repo);
  if (reply === '') return;
  // The same comment is not feedback twice.
  const assumed = job.recovery?.assumed;
  if (assumed !== undefined) apply(ctx, job, { kind: 'late-answer', patch: recovered(ctx, job, { assumed: { ...assumed, at: ctx.deps.now().toISOString() } }), silent: true });
  const done = answerFromIssue(ctx, job, reply);
  if ('error' in done) ctx.deps.log(`factory: the reply on issue ${job.item.id} for ${job.id} was not taken: ${done.error}`);
}

/** The jobs of an issue that wait for an answer, or went on without one, and were not looked at for a minute (they are marked as looked at now). */
function repliesDue(ctx: EngineCtx, projectId: string): FactoryJob[] {
  const now = ctx.deps.now().getTime();
  const due = (job: FactoryJob): boolean => {
    const key = `reply\0${jobKey(job)}`;
    if (!(job.stage === 'needs-info' || takesLate(job)) || job.item.source !== 'issue' || now - (ctx.reconciled.get(key) ?? 0) < REPLY_MS) return false;
    ctx.reconciled.set(key, now);
    return true;
  };
  return ctx.deps.store.listJobs(projectId).filter(due);
}

/** Looks on the issue of each of these jobs for the answer to its question. */
async function readReplies(ctx: EngineCtx, jobs: FactoryJob[]): Promise<void> {
  for (const job of jobs) await guard(ctx, `reply on the issue of ${job.id}`, () => readReply(ctx, job));
}

export { readReplies, repliesDue };
