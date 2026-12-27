// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-opinion.ts: the second opinion on a job that is about to stop and wait for a person: a judge reads what happened and picks one move
// from the list the engine gives it. It runs as the approver does (its provider and its model), and it only reads.
import type { OpinionOutput } from '../../common/factory/outputs';
import type { FactoryJob } from '../../common/factory/types';
import { runnerOf } from './agent-run';
import type { StageRunInfo, StopFacts } from './engine-types';
import { opinionPrompt } from './prompts-opinion';
import { OPINION_SCHEMA } from './schemas';
import { JUDGE_TIMEOUT_MS, promptContext, providerOf, runStage } from './stage-run';
import type { RunHook, StageDeps } from './stage-run';

interface OpinionResult {
  output: OpinionOutput;
  costUsd: number;
  runs: StageRunInfo[];
}

async function giveOpinion(deps: StageDeps, job: FactoryJob, stop: StopFacts, hook: RunHook): Promise<OpinionResult> {
  const settings = deps.settings(job.projectId);
  const context = await promptContext(deps, job, { provider: providerOf(deps, job, 'approve', hook) });
  const run = await runStage<OpinionOutput>(
    deps,
    job,
    {
      name: 'opinion',
      log: 'opinion.log',
      mode: 'judge',
      cwd: job.worktree ?? job.folder,
      prompt: opinionPrompt(context, stop, deps.files.list(job.projectId, job.id)),
      ...runnerOf(settings, 'approve', settings.models.approve, hook.instead),
      effort: 'high',
      schema: OPINION_SCHEMA,
      budgetUsd: settings.budgets.judgeUsd,
      timeoutMs: JUDGE_TIMEOUT_MS,
    },
    hook,
  );
  return { output: run.output, costUsd: run.costUsd, runs: [run.run] };
}

export { giveOpinion };
export type { OpinionResult };
