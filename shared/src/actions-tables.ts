// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fixed lists of the Actions view: states, events, search qualifiers and the pages that stay on GitHub
// (part of actions-model.ts). No DOM, no Node.
import type { RunStateInfo, StateBucket } from './actions-types';

const STATUSES: readonly string[] = Object.freeze(['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending']);
const CONCLUSIONS: readonly string[] = Object.freeze(['success', 'failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'action_required', 'stale', 'startup_failure']);

// The Status menu and `is:`, in the order GitHub's menu lists them.
const STATUS_FILTERS: readonly { value: string; label: string }[] = Object.freeze([
  { value: 'success', label: 'Success' },
  { value: 'failure', label: 'Failure' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'queued', label: 'Queued' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'action_required', label: 'Action required' },
  { value: 'startup_failure', label: 'Startup failure' },
  { value: 'timed_out', label: 'Timed out' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'stale', label: 'Stale' },
  { value: 'completed', label: 'Completed' },
  { value: 'requested', label: 'Requested' },
  { value: 'pending', label: 'Pending' },
]);

// bucket: what icon and colour a state gets. label: the word GitHub shows.
// a11y: what GitHub's run rows say to a screen reader. verb: a job's header.
type StateWords = Omit<RunStateInfo, 'key'>;
// The three a state falls back on are always there.
const STATE_WORDS: Readonly<Record<string, StateWords>> & Readonly<Record<'in_progress' | 'neutral' | 'queued', StateWords>> = Object.freeze({
  success: { bucket: 'success', label: 'Success', a11y: 'completed successfully', verb: 'succeeded' },
  failure: { bucket: 'failure', label: 'Failure', a11y: 'failed', verb: 'failed' },
  timed_out: { bucket: 'failure', label: 'Timed out', a11y: 'timed out', verb: 'timed out' },
  startup_failure: { bucket: 'failure', label: 'Startup failure', a11y: 'failed at startup', verb: 'failed at startup' },
  cancelled: { bucket: 'cancelled', label: 'Cancelled', a11y: 'cancelled', verb: 'was cancelled' },
  skipped: { bucket: 'skipped', label: 'Skipped', a11y: 'skipped', verb: 'was skipped' },
  neutral: { bucket: 'neutral', label: 'Neutral', a11y: 'completed with a neutral result', verb: 'completed' },
  stale: { bucket: 'neutral', label: 'Stale', a11y: 'stale', verb: 'went stale' },
  action_required: { bucket: 'action', label: 'Action required', a11y: 'requires action with the application', verb: 'needs an action' },
  in_progress: { bucket: 'running', label: 'In progress', a11y: 'currently running', verb: 'is running' },
  queued: { bucket: 'queued', label: 'Queued', a11y: 'queued', verb: 'is queued' },
  requested: { bucket: 'queued', label: 'Requested', a11y: 'requested', verb: 'is requested' },
  pending: { bucket: 'queued', label: 'Pending', a11y: 'pending', verb: 'is pending' },
  waiting: { bucket: 'waiting', label: 'Waiting', a11y: 'waiting', verb: 'is waiting' },
});

const ACTIVE: readonly string[] = Object.freeze(['queued', 'in_progress', 'waiting', 'requested', 'pending']);

// Of several jobs together (a matrix, a node of the graph), the state that
// speaks for all of them, as GitHub's graph shows a group.
const BUCKET_WEIGHT: Record<StateBucket, number> = { failure: 7, action: 6, running: 5, waiting: 4, queued: 3, cancelled: 2, neutral: 1, success: 1, skipped: 0 };

// The events a workflow can run on (docs.github.com, "Events that trigger
// workflows"), and `dynamic`: runs GitHub starts itself (Copilot, Dependabot,
// code scanning).
const EVENTS: readonly string[] = Object.freeze([
  'branch_protection_rule',
  'check_run',
  'check_suite',
  'create',
  'delete',
  'deployment',
  'deployment_status',
  'discussion',
  'discussion_comment',
  'dynamic',
  'fork',
  'gollum',
  'image_version',
  'issue_comment',
  'issues',
  'label',
  'merge_group',
  'milestone',
  'page_build',
  'public',
  'pull_request',
  'pull_request_review',
  'pull_request_review_comment',
  'pull_request_target',
  'push',
  'registry_package',
  'release',
  'repository_dispatch',
  'schedule',
  'status',
  'watch',
  'workflow_call',
  'workflow_dispatch',
  'workflow_run',
]);

const QUALIFIERS: readonly string[] = Object.freeze(['workflow', 'event', 'is', 'branch', 'actor', 'created']);

// The Management pages that stay on GitHub, opened in the app's web panel.
const GITHUB_PAGES: Readonly<Record<string, { label: string; path: string }>> = Object.freeze({
  runners: { label: 'Runners', path: 'settings/actions/runners' },
  newRunner: { label: 'New self-hosted runner', path: 'settings/actions/runners/new' },
  attestations: { label: 'Attestations', path: 'attestations' },
  usageMetrics: { label: 'Usage metrics', path: 'actions/metrics/usage' },
  performanceMetrics: { label: 'Performance metrics', path: 'actions/metrics/performance' },
  caches: { label: 'Caches', path: 'actions/caches' },
  deployments: { label: 'Deployments', path: 'deployments' },
});

export { STATUSES, CONCLUSIONS, STATUS_FILTERS, STATE_WORDS, ACTIVE, BUCKET_WEIGHT, EVENTS, QUALIFIERS, GITHUB_PAGES };
