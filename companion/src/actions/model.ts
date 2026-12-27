// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view on the phone: what the computer's actions.js answers, and
// the pure logic of the screens. What is the same as on the desktop (states,
// what started a run, the search's qualifiers, the job graph, the "Run
// workflow" fields, log lines) comes from the shared actions-model.js; keep
// the rest in step with the desktop's project-actions-view.js.

import type Ionicons from '@expo/vector-icons/Ionicons';

import { colors } from '@/theme';
import { isActive, runState, type RunStateInfo, type StateBucket } from '@axiboard/shared/actions-model';

import type { ActionsRepo, Deployment, DispatchField as AnswerDispatchField, Rate, Run, YamlJob as AnswerYamlJob } from '@axiboard/shared/remote/dto-actions';

export * from '@axiboard/shared/actions-model';

export type {
  ErrorCode,
  Rate,
  ActionsRepo,
  Workflow,
  WorkflowsAnswer,
  Run,
  RunsAnswer,
  Step,
  Job,
  Artifact,
  PendingDeployment,
  Approval,
  Annotation,
  RunAnswer,
  JobAnswer,
  LogAnswer,
  FileAnswer,
  DispatchAnswer,
  RefsAnswer,
  Cache,
  CachesAnswer,
  Runner,
  RunnersAnswer,
  Deployment,
  DeploymentsAnswer,
  PendingJob,
  PendingJobsAnswer,
  EditParams,
  EditAnswer,
} from '@axiboard/shared/remote/dto-actions';

// The answer's shapes: they stand before the shared model's looser ones of the same name (the export * above).
export type DispatchField = AnswerDispatchField;
export type YamlJob = AnswerYamlJob;

// --- Words and icons ---

export function errorTitle(code: string | undefined): string {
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

type IconName = keyof typeof Ionicons.glyphMap;

/** A state's icon and colour on the phone, as the desktop draws them. */
export const STATE_ICONS: Record<StateBucket, { name: IconName; color: string }> = {
  success: { name: 'checkmark-circle-outline', color: colors.running },
  failure: { name: 'close-circle-outline', color: colors.danger },
  cancelled: { name: 'ban-outline', color: colors.textFaint },
  skipped: { name: 'ban-outline', color: colors.textFaint },
  neutral: { name: 'remove-circle-outline', color: colors.textFaint },
  action: { name: 'warning-outline', color: colors.attention },
  running: { name: 'sync-outline', color: '#d9b45c' },
  queued: { name: 'ellipse-outline', color: colors.textDim },
  waiting: { name: 'time-outline', color: '#d9b45c' },
};

export function stateOf(item: { status?: string | null; conclusion?: string | null }): RunStateInfo {
  return runState(item.status, item.conclusion);
}

export type RunMenuKey = 'view-file' | 'cancel' | 'rerun' | 'rerun-failed' | 'approve' | 'web' | 'browser' | 'delete';

/** A run's "…" on the phone, as the desktop's: only what the account may do. */
export function runMenu(run: Pick<Run, 'status' | 'conclusion'>, canWrite: boolean): RunMenuKey[] {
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

export const RUN_MENU_LABELS: Record<RunMenuKey, string> = {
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
export function countText(total: number, filtered: boolean): string {
  const count = total > 2500 ? '2,500+' : total.toLocaleString('en-US');
  return `${count} workflow run${filtered ? ' result' : ''}${total === 1 ? '' : 's'}`;
}

/** A deployment's state as an icon's bucket and a word. */
export function deploymentState(d: Pick<Deployment, 'state' | 'status'>): { bucket: StateBucket; label: string } {
  const key = d.state === 'active' ? 'active' : d.status || d.state;
  const buckets: Record<string, StateBucket> = { active: 'success', success: 'success', inactive: 'neutral', destroyed: 'neutral', abandoned: 'cancelled', failure: 'failure', error: 'failure', in_progress: 'running', queued: 'queued', pending: 'queued', waiting: 'waiting' };
  return { bucket: buckets[key] || 'neutral', label: key ? `${key.charAt(0).toUpperCase()}${key.slice(1).replace(/_/g, ' ')}` : '' };
}

/** How often a run or a job is read again while it runs, a list while it is shown; never once GitHub's hourly budget is nearly used. */
export const LIST_POLL_MS = 30_000;
export const RUN_POLL_MS = 5_000;
export const LOW_BUDGET = 200;

export function pollDelay(answer: unknown, running: boolean, list = false): number | false {
  const rate = answer && typeof answer === 'object' && 'rate' in answer ? (answer as { rate?: Rate | null }).rate : null;
  if (rate && rate.remaining < LOW_BUDGET) return false;
  if (list) return LIST_POLL_MS;
  return running ? RUN_POLL_MS : false;
}

/** The pages that stay on GitHub, opened in the browser inside the app. */
export function githubUrl(repo: Pick<ActionsRepo, 'host' | 'owner' | 'repo'>, path: string): string {
  return `https://${repo.host}/${repo.owner}/${repo.repo}/${path}`;
}
