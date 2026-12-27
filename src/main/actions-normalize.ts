// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's answers as the Actions view takes them: workflows, runs, jobs, artifacts, reviews, concurrency groups
// and annotations.

import * as AM from '../../shared/src/actions-model';
import { textOf } from './actions-checks';
import type { GhAnnotation, GhApproval, GhArtifact, GhConcurrency, GhJob, GhPending, GhPullRequest, GhRun, GhStep, GhWorkflow, Target } from './actions-types';
import { isList } from '../common/unknown-values';

/** A list's entries that are there (GitHub answers null for some). */
export const present = <T>(item: T | null | undefined): item is T => !!item;

/** `otherwise` where GitHub gives nothing. */
export const orElse = <T, F>(value: T | null | undefined, otherwise: F): T | F => value || otherwise;
export const orNull = <T>(value: T | null | undefined): T | null => value || null;
export const orEmpty = (value: string | null | undefined): string => value || '';

export const login = (user?: { login?: string } | null): string => orEmpty(user?.login);

export function normalizeWorkflow(w: GhWorkflow) {
  const path = w.path || '';
  return {
    id: w.id,
    name: w.name || AM.fileName(path) || String(w.id),
    path,
    file: AM.fileName(path),
    state: w.state || 'active',
    url: w.html_url || '',
    badgeUrl: w.badge_url || '',
    // Copilot, Dependabot and code scanning runs: no file in the repository.
    dynamic: !path.startsWith('.github/workflows/'),
    createdAt: w.created_at || null,
    updatedAt: w.updated_at || null,
  };
}

const firstLine = (text: unknown) => textOf(text).split('\n')[0];

function isOwnPullRequest(p: GhPullRequest | null, own: string): p is GhPullRequest {
  return !!p?.base?.repo && textOf(p.base.repo.url).toLowerCase().endsWith(own);
}

// A run's pull_requests also lists pull requests of other repositories (forks
// that took the branch): only the repository's own count.
function ownPullRequests(r: GhRun, target: Target) {
  const own = `/repos/${target.owner}/${target.repo}`.toLowerCase();
  return (r.pull_requests || []).filter((p): p is GhPullRequest => isOwnPullRequest(p, own)).map((p) => ({ number: p.number, head: orEmpty(p.head?.ref), base: orEmpty(p.base?.ref) }));
}

function commitOf(commit: GhRun['head_commit']) {
  return commit ? { id: orEmpty(commit.id), message: firstLine(commit.message), author: orEmpty(commit.author?.name) } : null;
}

const referencedOf = (w: { path?: string; sha?: string; ref?: string }) => ({ path: orEmpty(w.path), sha: orEmpty(w.sha), ref: orEmpty(w.ref) });

export function normalizeRun(r: GhRun, target: Target) {
  const headRepo = orEmpty(r.head_repository?.full_name);
  const baseRepo = orEmpty(r.repository?.full_name);
  return {
    id: r.id,
    number: orElse(r.run_number, 0),
    attempt: orElse(r.run_attempt, 1),
    title: orEmpty(orElse(r.display_title, r.name)),
    workflowId: orNull(r.workflow_id),
    workflow: orEmpty(r.name),
    path: orEmpty(r.path),
    event: orEmpty(r.event),
    status: orNull(r.status),
    conclusion: orNull(r.conclusion),
    branch: orEmpty(r.head_branch),
    sha: orEmpty(r.head_sha),
    actor: login(r.actor),
    actorAvatar: orNull(r.actor?.avatar_url),
    triggeringActor: login(r.triggering_actor),
    headRepository: headRepo,
    fromFork: !!(headRepo && baseRepo && headRepo.toLowerCase() !== baseRepo.toLowerCase()),
    pullRequests: ownPullRequests(r, target),
    commit: commitOf(r.head_commit),
    createdAt: orNull(r.created_at),
    startedAt: orNull(r.run_started_at),
    updatedAt: orNull(r.updated_at),
    url: orEmpty(r.html_url),
    checkSuiteId: orNull(r.check_suite_id),
    checkSuiteNodeId: orNull(r.check_suite_node_id),
    referencedWorkflows: (r.referenced_workflows || []).map(referencedOf),
  };
}

function normalizeStep(s: GhStep) {
  return {
    number: s.number,
    name: s.name || '',
    status: s.status || null,
    conclusion: s.conclusion || null,
    startedAt: s.started_at || null,
    completedAt: s.completed_at || null,
  };
}

export function normalizeJob(j: GhJob) {
  return {
    id: j.id,
    name: orEmpty(j.name),
    status: orNull(j.status),
    conclusion: orNull(j.conclusion),
    createdAt: orNull(j.created_at),
    startedAt: orNull(j.started_at),
    completedAt: orNull(j.completed_at),
    url: orEmpty(j.html_url),
    runId: orNull(j.run_id),
    attempt: orElse(j.run_attempt, 1),
    runnerName: orEmpty(j.runner_name),
    runnerGroup: orEmpty(j.runner_group_name),
    labels: isList(j.labels) ? j.labels : [],
    workflow: orEmpty(j.workflow_name),
    branch: orEmpty(j.head_branch),
    sha: orEmpty(j.head_sha),
    steps: (j.steps || []).filter(present).map(normalizeStep),
  };
}

export function normalizeArtifact(a: GhArtifact) {
  return {
    id: a.id,
    name: orEmpty(a.name),
    size: orElse(a.size_in_bytes, 0),
    digest: orNull(a.digest),
    expired: !!a.expired,
    createdAt: orNull(a.created_at),
    updatedAt: orNull(a.updated_at),
    expiresAt: orNull(a.expires_at),
  };
}

type GhReviewer = NonNullable<NonNullable<GhPending['reviewers']>[number]>;

const reviewerOf = (r: GhReviewer) => ({
  type: orEmpty(r.type),
  name: orEmpty(r.reviewer?.login || r.reviewer?.slug || r.reviewer?.name),
});

export function normalizePending(p: GhPending) {
  const env = p.environment || {};
  return {
    environment: { id: orNull(env.id), name: orEmpty(env.name), url: orEmpty(env.html_url) },
    waitTimer: orElse(p.wait_timer, 0),
    waitTimerStartedAt: orNull(p.wait_timer_started_at),
    canApprove: !!p.current_user_can_approve,
    reviewers: (p.reviewers || []).filter(present).map(reviewerOf),
  };
}

export function normalizeApproval(a: GhApproval) {
  return {
    state: a.state || '',
    user: login(a.user),
    comment: a.comment || '',
    environments: (a.environments || []).filter(present).map((e) => e.name || ''),
  };
}

export function normalizeConcurrency(json: GhConcurrency | null) {
  const groups = (json && (json.concurrency_groups || json.groups)) || [];
  return groups.filter(present).map((g) => ({
    name: g.group_name || g.name || '',
    members: (g.group_members || g.members || []).filter(present).map((m) => ({
      runId: m.run_id || null,
      jobId: m.job_id || null,
      status: m.status || '',
      position: Number.isFinite(m.position) ? m.position : null,
    })),
  }));
}

export function normalizeAnnotation(a: GhAnnotation) {
  return {
    path: orEmpty(a.path),
    startLine: orNull(a.start_line),
    endLine: orNull(a.end_line),
    startColumn: orNull(a.start_column),
    endColumn: orNull(a.end_column),
    level: textOf(a.annotation_level || 'notice').toLowerCase(), // notice | warning | failure
    title: orEmpty(a.title),
    message: orEmpty(a.message),
    details: orEmpty(a.raw_details),
    url: orEmpty(a.blob_href),
  };
}
