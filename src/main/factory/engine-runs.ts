// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which provider and model ran each stage of a job, and what it cost. The stage runner reports the runs of a stage with its
// result; this wraps it, so that every stage that ends well writes them on the job (the next change of the job, by the step
// that ran the stage, starts from that) and lifts the pause of a provider that answered. A stage that failed leaves nothing.
import type { FactoryJob, StageRunRecord } from '../../common/factory/types';
import { apply, currentJob } from './engine-core';
import type { EngineCtx } from './engine-core';
import { clearPause } from './engine-provider';
import type { StageRunInfo } from './engine-types';

/** The runs a job keeps: the latest ones. */
const MAX_RUNS = 100;

/** Writes the runs of a stage that just ended on the job; the job moved on (or was stopped) while it ran: the step is given up. */
function record(ctx: EngineCtx, job: FactoryJob, runs: StageRunInfo[] | undefined): void {
  if (runs === undefined || runs.length === 0) return;
  const at = ctx.deps.now().toISOString();
  const kept = [...(currentJob(ctx, job).runs ?? []), ...runs.map((run): StageRunRecord => ({ ...run, at }))].slice(-MAX_RUNS);
  apply(ctx, job, { kind: 'run', patch: { runs: kept }, silent: true, data: { runs: runs.map((run) => `${run.stage} on ${run.provider}`) } });
  for (const run of runs) clearPause(ctx, run.provider, job.projectId);
}

/** `stage` with the runs of its result written on the job. */
function recorded<A extends unknown[], R extends { runs?: StageRunInfo[] }>(ctx: EngineCtx, stage: (job: FactoryJob, ...rest: A) => Promise<R>): (job: FactoryJob, ...rest: A) => Promise<R> {
  return async (job, ...rest) => {
    const result = await stage(job, ...rest);
    record(ctx, job, result.runs);
    return result;
  };
}

/**
 * Makes the stage runner of the engine write the runs of every stage on the job. It wraps the methods of the runner it was given,
 * in place (the engine owns it): the steps go on calling `deps.stages`, and whatever replaces a dependency later still counts.
 */
function recordRuns(ctx: EngineCtx): void {
  const { stages } = ctx.deps;
  const intake = stages.intake.bind(stages);
  const spec = stages.spec.bind(stages);
  const build = stages.build.bind(stages);
  const review = stages.review.bind(stages);
  const approve = stages.approve.bind(stages);
  const opinion = stages.opinion.bind(stages);
  stages.intake = recorded(ctx, intake);
  stages.spec = recorded(ctx, spec);
  stages.build = recorded(ctx, build);
  stages.review = recorded(ctx, review);
  stages.approve = recorded(ctx, approve);
  stages.opinion = recorded(ctx, opinion);
}

export { recordRuns };
