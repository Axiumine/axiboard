// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-budget.ts: what the jobs may spend. A job and a day have a cap in dollars (0: none). At 80% a person hears of it; at the cap a job
// stops and asks, and the day starts no new stage until tomorrow. A stage that starts gets what is left as its own cap, so one long
// run cannot go far past it. What a provider does not price (Codex) is not in the sums.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { FactoryJob } from '../../common/factory/types';
import { fieldsOf } from '../../common/unknown-values';
import type { EngineDeps } from './engine-types';

type Deps = Pick<EngineDeps, 'store' | 'now' | 'notifyProject'>;

const NOTE = 'spent';
const WARN_SHARE = 0.8;

const money = (usd: number): string => `$${usd.toFixed(2)}`;

/** The local day, as the notes keep it. */
function dayOf(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

/** What the stages of today cost so far. */
function spentToday(deps: Pick<Deps, 'store' | 'now'>, projectId: string): number {
  const { day, usd } = fieldsOf(deps.store.note(projectId, NOTE));
  return day === dayOf(deps.now()) && typeof usd === 'number' ? usd : 0;
}

/** Whether what is spent went over the warning share of a cap with the last cost. */
const crossed = (before: number, after: number, cap: number): boolean => cap > 0 && before < cap * WARN_SHARE && after >= cap * WARN_SHARE;

/** What a job spent since its cap began to count: from the start, or from when a person let it go on. */
const spentOf = (job: FactoryJob): number => job.costUsd - (job.recovery?.capFrom ?? 0);

/** Adds a cost to the day, and says so once when the day comes near its cap. */
function addDaySpend(deps: Deps, projectId: string, usd: number): void {
  const { dayBudgetUsd } = rulesOf(deps.store.settings(projectId));
  const before = spentToday(deps, projectId);
  deps.store.saveNote(projectId, NOTE, { day: dayOf(deps.now()), usd: before + usd });
  if (crossed(before, before + usd, dayBudgetUsd)) deps.notifyProject(projectId, `The factory spent ${money(before + usd)} of the ${money(dayBudgetUsd)} of today.`);
}

/** Adds the cost of a stage to the day, and says so once when the job (as it is after it) comes near its own cap. */
function addSpend(deps: Deps, job: FactoryJob, usd: number): void {
  if (usd <= 0) return;
  const { projectId } = job;
  addDaySpend(deps, projectId, usd);
  const { jobBudgetUsd } = rulesOf(deps.store.settings(projectId));
  const spent = spentOf(job);
  if (crossed(spent - usd, spent, jobBudgetUsd)) deps.notifyProject(projectId, `${job.item.title}: ${money(spent)} spent of its ${money(jobBudgetUsd)}.`);
}

/** What the day has left; Infinity without a cap. */
function dayLeft(deps: Pick<Deps, 'store' | 'now'>, projectId: string): number {
  const { dayBudgetUsd } = rulesOf(deps.store.settings(projectId));
  return dayBudgetUsd === 0 ? Infinity : dayBudgetUsd - spentToday(deps, projectId);
}

/** What the job has left of its own cap; Infinity without one. */
function jobLeft(deps: Pick<Deps, 'store'>, job: FactoryJob): number {
  const { jobBudgetUsd } = rulesOf(deps.store.settings(job.projectId));
  return jobBudgetUsd === 0 ? Infinity : jobBudgetUsd - spentOf(job);
}

/** The most the next stage of a job may spend. */
const budgetLeft = (deps: Pick<Deps, 'store' | 'now'>, job: FactoryJob): number => Math.min(dayLeft(deps, job.projectId), jobLeft(deps, job));

/** What a job at its cap asks. */
function capQuestion(deps: Pick<Deps, 'store'>, job: FactoryJob): string {
  const { jobBudgetUsd } = rulesOf(deps.store.settings(job.projectId));
  return `The job spent ${money(spentOf(job))}, and its cap is ${money(jobBudgetUsd)}. Retry lets it spend as much again; you can also raise the cap in the settings, or reject the job.`;
}

export { addDaySpend, addSpend, budgetLeft, capQuestion, dayLeft, jobLeft, spentToday };
