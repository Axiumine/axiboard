// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-checks.ts: the checks that fail on the pull request of a job and not on its base branch, as what the builder has to put right: their
// names, and the end of their logs in a file of the job.
import type { ReviewFinding } from '../../common/factory/outputs';
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { guard } from './engine-core';
import type { FailedCheck } from './github-checks';

/** How many failed checks the builder gets the log of. */
const MAX_LOGS = 3;

/** What stopped a merge: `mend` is what the builder is asked to put right, when it can. */
interface Problem {
  error: string;
  mend?: { summary: string; findings: ReviewFinding[] };
}

/** The end of the log of the checks that failed, in a file of the job; a log GitHub does not give is left out. */
async function writeCheckLogs(ctx: EngineCtx, job: FactoryJob, repo: string, failed: FailedCheck[]): Promise<string> {
  const file = `round-${job.round}/pr-checks.log`;
  const parts: string[] = [];
  for (const check of failed.slice(0, MAX_LOGS)) {
    await guard(ctx, `log of the check ${check.name}`, async () => {
      const log = await ctx.deps.github.checkLog(repo, check.url);
      if (log !== null) parts.push(`## ${check.name}\n${log}`);
    });
  }
  ctx.deps.files.write(job.projectId, job.id, file, `${parts.join('\n\n') || 'GitHub gave no log.'}\n`);
  return file;
}

/** Checks that fail on the pull request and not on the base branch too: the builder gets their names and their logs. */
async function failedChecks(ctx: EngineCtx, job: FactoryJob, repo: string, failed: FailedCheck[]): Promise<Required<Problem> | null> {
  const onBase = new Set(await ctx.deps.github.failingChecks(repo, job.baseBranch));
  const own = failed.filter((check) => !onBase.has(check.name));
  if (own.length === 0) return null;
  const file = await writeCheckLogs(ctx, job, repo, own);
  const error = `Checks fail on the pull request: ${own.map((check) => check.name).join(', ')}.`;
  return { error, mend: { summary: error, findings: own.map((check) => ({ where: check.name, problem: 'This check fails on GitHub and passes on the base branch.', fix: `Read ${file} in the job folder and put right what it shows.` })) } };
}

export { failedChecks };
export type { Problem };
