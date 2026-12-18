// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and the numbers of the Pipelines view: the state of a pipeline, a job or a deployment as GitLab names
// it (turned into the buckets the Actions icons draw), durations, sizes, what started a pipeline, and the lists the
// filters offer.
import type { RunStateInfo, StateBucket } from '../../../../../shared/src/actions-model';
import * as AM from '../../../../../shared/src/actions-model';
import type { Job, Pipeline } from './types';

type Words = [bucket: StateBucket, label: string, a11y: string, verb: string];

const STATES: Record<string, Words | undefined> = {
  success: ['success', 'Passed', 'passed', 'passed'],
  failed: ['failure', 'Failed', 'failed', 'failed'],
  running: ['running', 'Running', 'running', 'is running'],
  pending: ['queued', 'Pending', 'pending', 'is pending'],
  created: ['queued', 'Created', 'created', 'was created'],
  preparing: ['queued', 'Preparing', 'preparing', 'is preparing'],
  waiting_for_resource: ['waiting', 'Waiting for resource', 'waiting for a resource', 'is waiting for a resource'],
  scheduled: ['waiting', 'Scheduled', 'scheduled', 'is scheduled'],
  manual: ['action', 'Manual', 'waiting for a manual action', 'needs a manual action'],
  canceling: ['running', 'Canceling', 'being canceled', 'is being canceled'],
  canceled: ['cancelled', 'Canceled', 'canceled', 'was canceled'],
  cancelled: ['cancelled', 'Canceled', 'canceled', 'was canceled'],
  skipped: ['skipped', 'Skipped', 'skipped', 'was skipped'],
};

const FAILED_ALLOWED: Words = ['neutral', 'Failed (allowed)', 'failed, and allowed to fail', 'failed, and is allowed to'];
const ACTIVE = new Set(['running', 'pending', 'created', 'preparing', 'waiting_for_resource', 'scheduled', 'canceling']);
const FINISHED = new Set(['success', 'failed', 'canceled', 'cancelled', 'skipped']);

/** The icon, the label and the words of a GitLab status; a job that failed but may is shown as such. */
export function stateOf(status: string, allowFailure = false): RunStateInfo {
  const known = status === 'failed' && allowFailure ? FAILED_ALLOWED : STATES[status];
  const [bucket, label, a11y, verb] = known ?? ['neutral', status || 'Unknown', status || 'unknown', `is ${status || 'unknown'}`];
  return { key: status, bucket, label, a11y, verb };
}

/** Whether a pipeline or a job is still going: waiting to run, running, or being canceled. */
export const isActive = (status: string): boolean => ACTIVE.has(status);

/** Whether a pipeline or a job is over: it can be retried. */
export const isFinished = (status: string): boolean => FINISHED.has(status);

/** The time a pipeline or a job took: what GitLab says once it is over, the time since it started while it runs. */
export function took(item: Pick<Pipeline | Job, 'duration' | 'startedAt' | 'finishedAt' | 'status'>, now: Date): string {
  if (item.duration !== null && !isActive(item.status)) return AM.formatDuration(item.duration * 1000);
  return AM.formatDuration(AM.durationMs(item.startedAt, item.finishedAt, now.getTime()));
}

/** "3m 8s" for a number of seconds, "" for none. */
export const seconds = (value: number | null): string => (value === null ? '' : AM.formatDuration(value * 1000));

export const bytes = (value: number | null): string => (value === null ? '' : AM.formatBytes(value));

const SOURCES: Record<string, string | undefined> = {
  push: 'Push',
  web: 'Run from the web',
  trigger: 'Trigger',
  schedule: 'Schedule',
  api: 'API',
  external: 'External',
  pipeline: 'Another pipeline',
  chat: 'Chat',
  webide: 'Web IDE',
  merge_request_event: 'Merge request',
  parent_pipeline: 'Parent pipeline',
  external_pull_request_event: 'External pull request',
  security_orchestration_policy: 'Security policy',
};

/** What started a pipeline, in words. */
export function sourceWords(source: string): string {
  const known = SOURCES[source];
  if (known) return known;
  const spaced = source.replace(/_/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : 'Unknown';
}

/** The name a pipeline goes by: the one it was given, else what it ran for. */
export function titleOf(pipeline: Pipeline): string {
  if (pipeline.name) return pipeline.name;
  return pipeline.mrIid === null ? `Pipeline #${pipeline.iid ?? pipeline.id}` : `Merge request !${pipeline.mrIid}`;
}

/** The branch or tag of a pipeline; a merge request pipeline has none of its own. */
export const refOf = (pipeline: Pick<Pipeline, 'ref' | 'mrIid'>): string => (pipeline.mrIid === null ? pipeline.ref : `!${pipeline.mrIid}`);

export const STATUS_FILTERS: { value: string; label: string }[] = ['running', 'pending', 'success', 'failed', 'canceled', 'skipped', 'created', 'manual', 'scheduled', 'waiting_for_resource', 'preparing']
  .map(value => ({ value, label: stateOf(value).label }));

export const SOURCE_FILTERS: { value: string; label: string }[] = ['push', 'merge_request_event', 'web', 'schedule', 'api', 'trigger', 'pipeline', 'parent_pipeline', 'external']
  .map(value => ({ value, label: sourceWords(value) }));

export const plural = (n: number, word: string): string => `${n} ${n === 1 ? word : word + 's'}`;

/** The short form of a commit hash. */
export const shortSha = (sha: string): string => sha.slice(0, 8);
