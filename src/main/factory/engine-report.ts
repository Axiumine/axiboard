// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The report of the factory: what happened since the user last looked at the tab (the morning report), and how many
// jobs of a project were merged (the report and Ask show it; no level waits for it).
import type { FactoryJob, FactoryReport, FactorySettings } from '../../common/factory/types';
import type { EngineDeps } from './engine-types';
import { fieldsOf } from '../../common/unknown-values';

const DAY_MS = 24 * 60 * 60 * 1000;
const EVENTS_READ = 200;

/** How many of the jobs were merged. */
function mergedCount(jobs: readonly FactoryJob[]): number {
  return jobs.filter((job) => job.stage === 'merged').length;
}

const entry = (job: FactoryJob): { jobId: string; title: string } => ({ jobId: job.id, title: job.item.title });

/** Why a stopped or rejected job ended: where a person stopped it, or what the engine said when it rejected it. */
function whyEnded(job: FactoryJob): string {
  return job.stage === 'stopped' ? `Stopped in ${job.resumeStage ?? 'queued'}.` : String(job.question);
}

/** The jobs the approver passed on its own since `since`: it said APPROVE, and no person was asked. */
function decidedSince(
  store: EngineDeps['store'],
  jobs: readonly FactoryJob[],
  since: string,
): FactoryReport['decided'] {
  const approved = (job: FactoryJob): boolean =>
    store
      .events(job.projectId, job.id, EVENTS_READ)
      .some((event) => event.at > since && event.kind === 'approve' && fieldsOf(event.data).decision === 'APPROVE');
  return jobs.filter(approved).map((job) => ({ ...entry(job), decision: 'APPROVE' }));
}

const WENT_ON: Partial<Record<string, string>> = { retry: 'Ran the stage again', round: 'One more round, another way', respec: 'Wrote the spec again', assume: 'Went on without your answer', follow: 'Took up its pull request again', revert: 'Prepared a pull request that undoes it' };

/** The jobs that were about to stop and went on by a second opinion since `since`, each with the last move and the cause. */
function recoveredSince(store: EngineDeps['store'], jobs: readonly FactoryJob[], since: string): { jobId: string; title: string; why: string }[] {
  return jobs.flatMap((job) => {
    const moves = store.events(job.projectId, job.id, EVENTS_READ).filter((event) => event.at > since && event.kind === 'recovered');
    const last = moves.reduce<(typeof moves)[number] | undefined>((latest, event) => (latest === undefined || event.at >= latest.at ? event : latest), undefined);
    if (last === undefined) return [];
    const { move, why } = fieldsOf(last.data);
    return [{ ...entry(job), why: `${WENT_ON[String(move)] ?? String(move)}: ${String(why)}` }];
  });
}

/** The report from the jobs that changed after the user last looked (or in the last 24 hours), null when nothing did. */
function buildReport(
  deps: Pick<EngineDeps, 'store' | 'now'>,
  settings: FactorySettings,
  jobs: readonly FactoryJob[],
): FactoryReport | null {
  const since = settings.seenAt ?? new Date(deps.now().getTime() - DAY_MS).toISOString();
  const recent = jobs.filter((job) => job.updatedAt > since);
  const ended = recent.filter((job) => job.stage === 'stopped' || (job.stage === 'rejected' && job.question !== undefined));
  const report: FactoryReport = {
    since,
    merged: recent.filter((job) => job.stage === 'merged').map(entry),
    prReady: recent.filter((job) => job.stage === 'pr-ready').map(entry),
    needsYou: recent.filter((job) => job.stage === 'needs-info' || job.stage === 'needs-human').map(entry),
    stopped: ended.map((job) => ({ ...entry(job), why: whyEnded(job) })),
    decided: decidedSince(deps.store, recent, since),
  };
  const recovered = recoveredSince(deps.store, recent, since);
  if (recovered.length > 0) report.recovered = recovered;
  const empty = [report.merged, report.prReady, report.needsYou, report.stopped, report.decided].every((list) => list.length === 0);
  return empty ? null : report;
}

export { buildReport, mergedCount };
