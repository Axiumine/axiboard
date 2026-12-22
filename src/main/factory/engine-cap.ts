// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why a job that was to merge alone cannot: the one sentence a person reads in the notice of a job that is ready, instead of
// a merge. The same rules answer when the job is approved and again right before the merge, and each says its own cause.
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { cachedPreflight, freshPreflight } from './engine-core';
import type { PreflightResult } from './engine-types';

const LEAVES_IT = 'so the engine leaves the merge to you';
const NO_CONSENT = `The consent to merge alone is not in place for this project, ${LEAVES_IT}.`;
const NO_REMOTE = 'This folder has no GitHub remote, so there is no pull request to merge. Merge the branch yourself.';
const OWN_REPO = `Merging alone is off for Axiboard's own repository, ${LEAVES_IT}.`;
const ASSUMED = `Nobody answered a question of this job and the factory went on with an answer of its own, ${LEAVES_IT}.`;
const LEVEL_LOWERED = `Merging alone was turned off for this job, ${LEAVES_IT}.`;

/** Why the preflight of a folder does not let a job merge alone, or null when it does. */
function capNote(preflight: PreflightResult, base: string): string | null {
  if (preflight.maxLevel === 'merge') return null;
  if (preflight.items.some((item) => item.key === 'own-repo')) return OWN_REPO;
  if (preflight.maxLevel === 'pr') return `${base} does not require pull requests, ${LEAVES_IT}. Turn on its protection on GitHub to let the factory merge alone.`;
  return `GitHub did not confirm that ${base} requires pull requests (it could not be read, or the protection is off), ${LEAVES_IT}.`;
}

/** Why `job` cannot merge alone now, or null: the consent as it is now, GitHub, and the preflight (the last one read, or one read again). */
async function mergeNote(ctx: EngineCtx, job: FactoryJob, read: 'cached' | 'fresh'): Promise<string | null> {
  if (ctx.deps.store.settings(job.projectId).mergeConsentAt === undefined) return NO_CONSENT;
  if (job.recovery?.assumed !== undefined) return ASSUMED;
  if ((await ctx.deps.repoOf(job.folder)) === null) return NO_REMOTE;
  const preflight = await (read === 'fresh' ? freshPreflight : cachedPreflight)(ctx, job.projectId, job.folder);
  return capNote(preflight, job.baseBranch);
}

export { LEVEL_LOWERED, mergeNote };
