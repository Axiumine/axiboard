// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why a job that was to merge alone cannot: the one sentence a person reads in the notice of a job that is ready, instead of
// a merge. At the level that merges, what the person consented to is the only word needed: neither the protection of the base
// branch, nor whose repository it is, nor an answer the factory gave itself holds a merge back. The same rules answer when the
// job is approved, right before the merge and while its commit waits in the merge queue.
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { currentJob } from './engine-core';

const LEAVES_IT = 'so the engine leaves the merge to you';
const NO_CONSENT = `The consent to merge alone is not in place for this project, ${LEAVES_IT}.`;
const NO_REMOTE = 'This folder has no GitHub remote, so there is no pull request to merge. Merge the branch yourself.';
const LEVEL_LOWERED = `Merging alone was turned off for this job, ${LEAVES_IT}.`;

/** Why `job` cannot merge alone now, or null: the consent as it is now, and a remote to merge on. */
async function mergeNote(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  if (ctx.deps.store.settings(job.projectId).mergeConsentAt === undefined) return NO_CONSENT;
  return (await ctx.deps.repoOf(job.folder)) === null ? NO_REMOTE : null;
}

/** Why a job on its way to the merge may no longer make it alone: its level, read again, or `mergeNote`; null while it may. */
async function heldBack(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  return currentJob(ctx, job).level === 'merge' ? mergeNote(ctx, job) : LEVEL_LOWERED;
}

export { heldBack, mergeNote };
