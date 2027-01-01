// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the screens of GitHub Actions say and offer beyond actions-model.ts, on the phone and on the terminal. Pure.
import { isActive, runState, type RunStateInfo, type StateBucket } from './actions-model';
import { isRecord } from './is-record';
import type { ActionsRepo, Deployment, Run } from './remote/dto-actions';

// --- Words and icons ---

function errorTitle(code: string | undefined): string {
  switch (code) {
    case 'gh-missing':
      return 'The GitHub CLI is needed';
    case 'gh-auth':
      return 'Sign in to GitHub';
    case 'no-github-remote':
      return 'No GitHub remote';
    case 'not-found':
      return 'Not found on GitHub';
    case 'rate-limited':
      return 'GitHub needs a pause';
    default:
      return 'GitHub Actions could not be read';
  }
}

function stateOf(item: { status?: string | null; conclusion?: string | null }): RunStateInfo {
  return runState(item.status, item.conclusion);
}

type RunMenuKey = 'view-file' | 'cancel' | 'rerun' | 'rerun-failed' | 'approve' | 'web' | 'browser' | 'delete';

/** A run's "…" on the phone, as the desktop's: only what the account may do. */
function runMenu(run: Pick<Run, 'status' | 'conclusion'>, canWrite: boolean): RunMenuKey[] {
  const active = isActive(run.status);
  const keys: RunMenuKey[] = ['view-file'];
  if (canWrite) {
    if (active) keys.push('cancel');
    else keys.push('rerun');
    if (!active && ['failure', 'cancelled', 'timed_out', 'startup_failure'].includes(String(run.conclusion))) keys.push('rerun-failed');
    if (run.conclusion === 'action_required') keys.push('approve');
  }
  keys.push('web', 'browser');
  if (canWrite && !active) keys.push('delete');
  return keys;
}

const RUN_MENU_LABELS: Record<RunMenuKey, string> = {
  'view-file': 'View workflow file',
  cancel: 'Cancel run',
  rerun: 'Re-run all jobs',
  'rerun-failed': 'Re-run failed jobs',
  approve: 'Approve and run',
  web: 'Open on GitHub here',
  browser: 'Open in the browser',
  delete: 'Delete workflow run',
};

/** "2,500+ workflow runs", "4 workflow run results" with a filter, as GitHub counts them. */
function countText(total: number, filtered: boolean): string {
  const count = total > 2500 ? '2,500+' : total.toLocaleString('en-US');
  return `${count} workflow run${filtered ? ' result' : ''}${total === 1 ? '' : 's'}`;
}

/** A deployment's state as an icon's bucket and a word. */
function deploymentState(d: Pick<Deployment, 'state' | 'status'>): { bucket: StateBucket; label: string } {
  const key = d.state === 'active' ? 'active' : d.status || d.state;
  const buckets: Partial<Record<string, StateBucket>> = { active: 'success', success: 'success', inactive: 'neutral', destroyed: 'neutral', abandoned: 'cancelled', failure: 'failure', error: 'failure', in_progress: 'running', queued: 'queued', pending: 'queued', waiting: 'waiting' };
  return { bucket: buckets[key] ?? 'neutral', label: key ? `${key.charAt(0).toUpperCase()}${key.slice(1).replace(/_/g, ' ')}` : '' };
}

/** How often a run or a job is read again while it runs, a list while it is shown; never once GitHub's hourly budget is nearly used. */
const LIST_POLL_MS = 30_000;
const RUN_POLL_MS = 5_000;
const LOW_BUDGET = 200;

function pollDelay(answer: unknown, running: boolean, list = false): number | false {
  const rate = isRecord(answer) ? answer['rate'] : null;
  const spent = isRecord(rate) && Number(rate['remaining']) < LOW_BUDGET;
  const going: number | false = running && RUN_POLL_MS;
  const every = list ? LIST_POLL_MS : going;
  return spent ? false : every;
}

/** What the view says once GitHub's hourly budget is almost used up, or null while there is enough of it. */
function lowBudgetText(rate: { remaining: number; resetAt?: string | number | null | undefined } | null | undefined): string | null {
  if (!rate || rate.remaining >= LOW_BUDGET) return null;
  const at = rate.resetAt ? new Date(rate.resetAt).toTimeString().slice(0, 5) : 'within the hour';
  return `GitHub's hourly budget for this account is almost used up (${rate.remaining} requests left): the view stops reading by itself until ${at}. Refresh still works.`;
}

/** Why a workflow that is not active does not run. */
function disabledWorkflowText(state: string): string {
  if (state === 'disabled_inactivity') return "This scheduled workflow is disabled because there hasn't been activity in this repository for at least 60 days.";
  if (state === 'disabled_fork') return 'Workflows are disabled in this fork.';
  return 'This workflow was disabled manually.';
}

/** The pages that stay on GitHub, opened in the browser inside the app. */
function githubUrl(repo: Pick<ActionsRepo, 'host' | 'owner' | 'repo'>, path: string): string {
  return `https://${repo.host}/${repo.owner}/${repo.repo}/${path}`;
}

export { errorTitle, stateOf, type RunMenuKey, runMenu, RUN_MENU_LABELS, countText, deploymentState, LIST_POLL_MS, RUN_POLL_MS, LOW_BUDGET, pollDelay, githubUrl, lowBudgetText, disabledWorkflowText };
