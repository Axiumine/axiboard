// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tab reading again by itself: how long to wait for the page on screen, and
// the timer that reads it.
import * as AM from '../../../../../shared/src/actions-model';
import type { ActionsTabController } from './controller';
import type { Page, RepoData } from './types';
import { kept } from '../kept';

export const ACT_LIST_POLL_MS = 30_000;
export const ACT_RUN_POLL_MS = 5_000;
export const ACT_BACKGROUND_POLL_MS = 60_000;
export const ACT_LOW_BUDGET = 200;

type RunPages = Extract<Page, { kind: 'run' | 'job' }>;

function runGoing(data: RepoData, page: RunPages): boolean {
  const entry = kept(data.extra, `run:${page.runId}@${page.attempt || ''}`);
  const run = entry?.data?.run;
  return !!run && AM.runStillGoing(run, entry.data?.jobs);
}

function jobGoing(data: RepoData, page: RunPages): boolean {
  const job = page.kind === 'job' ? kept(data.extra, `job:${page.jobId}`)?.data?.job : null;
  return !!job && AM.isActive(job.status);
}

/** A run or a job still going is read often; one that is over is not read again. */
function runDelay(data: RepoData, page: RunPages): number | null {
  return runGoing(data, page) || jobGoing(data, page) ? ACT_RUN_POLL_MS : null;
}

function pageDelay(data: RepoData): number | null {
  const page = data.page;
  if (page.kind === 'runs' || page.kind === 'deployments' || page.kind === 'pending') return ACT_LIST_POLL_MS;
  return page.kind === 'run' || page.kind === 'job' ? runDelay(data, page) : null;
}

export function actPollDelay(data: RepoData, { focused = true } = {}): number | null {
  if (data.rate && data.rate.remaining < ACT_LOW_BUDGET) return null;
  const delay = pageDelay(data);
  return delay === null || focused ? delay : Math.max(delay, ACT_BACKGROUND_POLL_MS);
}

/** Say once that the view stops reading by itself, when the hourly budget is almost used up. */
function warnLowBudget(controller: ActionsTabController, { rate }: RepoData): void {
  if (!rate || rate.remaining >= ACT_LOW_BUDGET || controller.state.notice) return;
  const at = rate.resetAt ? new Date(rate.resetAt).toTimeString().slice(0, 5) : 'within the hour';
  controller.setNotice({ kind: 'error', text: `GitHub's hourly budget for this account is almost used up (${rate.remaining} requests left): the view stops reading by itself until ${at}. Refresh still works.` });
}

/** Set the next read of the page on screen, in place of the one waiting. */
export function scheduleRead(controller: ActionsTabController): void {
  const state = controller.state;
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  const current = controller.current();
  if (!current || !controller.mounted || !controller.isActive()) return;
  const { data } = current;
  const focused = document.hasFocus();
  const delay = actPollDelay(data, { focused });
  warnLowBudget(controller, data);
  if (delay === null) return;
  state.timer = setTimeout(() => {
    state.timer = null;
    if (!controller.mounted || !controller.isActive() || state.dialogOpen) {
      controller.schedule();
      return;
    }
    controller.loadPage({ quiet: true });
  }, delay);
}
