// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-watch.ts: the base branch after a merge the factory made itself (the rule `followPrs`). The checks of the merge commit are looked at
// until they end; when one fails that did not fail before the merge, GitHub is asked for a draft pull request that undoes it, and the person
// is told. The factory never merges that one: whether to undo or to repair is theirs to say.
import { rulesOf } from '../../../shared/src/factory-rules';
import { holdsTexts, isList } from '../../common/unknown-values';
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { apply, guard } from './engine-core';

const NOTE = 'watched';
const LOOK_MS = 5 * 60_000;
/** Checks that have not started by then will not, and the ones that have not ended by then are left. */
const START_MS = 15 * 60_000;
const END_MS = 3 * 60 * 60_000;

interface Watched {
  jobId: string;
  commit: string;
  at: string;
}

const isWatched = (one: unknown): one is Watched => holdsTexts(one, ['jobId', 'commit', 'at']);

function watchedOf(ctx: EngineCtx, projectId: string): Watched[] {
  const kept = ctx.deps.store.note(projectId, NOTE);
  return isList(kept) ? kept.filter(isWatched) : [];
}

function keep(ctx: EngineCtx, projectId: string, watched: Watched[]): void {
  ctx.deps.store.saveNote(projectId, NOTE, watched.length === 0 ? null : watched);
}

/** Looks after the base branch from now on, for the merge commit of a job. */
function watchMerge(ctx: EngineCtx, job: FactoryJob, commit: string | null): void {
  if (commit === null || !rulesOf(ctx.deps.store.settings(job.projectId)).followPrs) return;
  keep(ctx, job.projectId, [...watchedOf(ctx, job.projectId), { jobId: job.id, commit, at: ctx.deps.now().toISOString() }]);
}

/** The checks the merge broke: none, or null while some still run. */
async function brokenBy(ctx: EngineCtx, repo: string, one: Watched, age: number): Promise<string[] | null> {
  const { github } = ctx.deps;
  const after = await github.commitChecks(repo, one.commit);
  if (after.state === 'pending' || (after.state === 'none' && age < START_MS)) return null;
  if (after.state !== 'fail') return [];
  const before = await github.checksBefore(repo, one.commit);
  if (before.state === 'pending') return null;
  const failed = new Set(before.failed.map(({ name }) => name));
  return after.failed.map(({ name }) => name).filter((name) => !failed.has(name));
}

/** The draft pull request that undoes the merge: the one that is there already, or a new one. */
async function prepareRevert(ctx: EngineCtx, repo: string, job: FactoryJob & { pr: { number: number } }, names: string): Promise<void> {
  const { github } = ctx.deps;
  const { pr } = job;
  const title = `Revert #${pr.number}: checks of ${job.baseBranch} fail`;
  const body = `These checks of ${job.baseBranch} fail since #${pr.number} was merged: ${names}.\n\nMerge this to undo the change, or close it and repair ${job.baseBranch}.`;
  const revert = (await github.findOpenPr(repo, `revert-${pr.number}-${String(job.branch)}`)) ?? (await github.revertPr(repo, pr.number, { title, body }));
  apply(ctx, job, { kind: 'recovered', data: { move: 'revert', why: `${names} fail on ${job.baseBranch}`, number: revert.number }, silent: true });
  ctx.deps.notifyProject(job.projectId, `Checks of ${job.baseBranch} fail since "${job.item.title}" was merged: ${names}. The draft pull request #${revert.number} undoes it; nothing is merged without you.`);
}

/** Looks at one merge; true when there is nothing more to look at. */
async function lookAt(ctx: EngineCtx, projectId: string, one: Watched): Promise<boolean> {
  const age = ctx.deps.now().getTime() - Date.parse(one.at);
  const job = ctx.deps.store.getJob(projectId, one.jobId);
  if (job?.pr === undefined || age > END_MS) return true;
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null) return true;
  const broken = await brokenBy(ctx, repo, one, age);
  if (broken === null) return false;
  if (broken.length > 0) await prepareRevert(ctx, repo, { ...job, pr: job.pr }, broken.join(', '));
  return true;
}

/** Looks, at most every 5 minutes, at the base branch after each merge the factory made. */
async function watchBases(ctx: EngineCtx, projectId: string): Promise<void> {
  const key = `watched\0${projectId}`;
  const now = ctx.deps.now().getTime();
  const watched = watchedOf(ctx, projectId);
  if (watched.length === 0 || now - (ctx.reconciled.get(key) ?? 0) < LOOK_MS) return;
  ctx.reconciled.set(key, now);
  const done = new Set<string>();
  for (const one of watched)
    await guard(ctx, `checks after the merge of ${one.jobId}`, async () => {
      if (await lookAt(ctx, projectId, one)) done.add(one.commit);
    });
  // Read again: another merge may have ended meanwhile.
  if (done.size > 0)
    keep(
      ctx,
      projectId,
      watchedOf(ctx, projectId).filter(({ commit }) => !done.has(commit)),
    );
}

export { watchBases, watchMerge };
