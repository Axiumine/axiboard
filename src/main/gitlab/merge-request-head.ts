// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-head.ts — the parts of a merge request's page as the view draws them: the head (the row and what
// the merge box needs), the approvals, a commit, a changed file, a pipeline and its jobs.

import { bool, dig, num, rows, str, text } from '../gql-read';
import type { Node } from '../gql-read';
import { personOf, pipelineOf, rowOf } from './merge-request-shapes';
import type { MrRow, Person, PipelineMark } from './merge-request-shapes';

/** The merge request as its page shows it. */
export interface MrHead extends MrRow {
  description: string;
  mergeWhenPipelineSucceeds: boolean;
  squash: boolean;
  removeSourceBranch: boolean;
  changesCount: number;
  divergedCommits: number;
  rebaseInProgress: boolean;
  mergeError: string | null;
  blockingDiscussionsResolved: boolean;
  locked: boolean;
  mergedBy: Person | null;
  closedBy: Person | null;
  canMerge: boolean;
  subscribed: boolean;
  sourceProjectId: number;
  targetProjectId: number;
}

const personOrNull = (node: unknown, base: string): Person | null => (typeof node === 'object' && node !== null ? personOf(node, base) : null);

export function headOf(mr: Node, base: string): MrHead {
  return {
    ...rowOf(mr, base),
    description: str(mr.description),
    mergeWhenPipelineSucceeds: bool(mr.merge_when_pipeline_succeeds),
    squash: bool(mr.squash),
    removeSourceBranch: bool(mr.force_remove_source_branch) || bool(mr.should_remove_source_branch),
    changesCount: Number.parseInt(str(mr.changes_count), 10) || 0,
    divergedCommits: num(mr.diverged_commits_count),
    rebaseInProgress: bool(mr.rebase_in_progress),
    mergeError: text(mr.merge_error),
    blockingDiscussionsResolved: mr.blocking_discussions_resolved !== false,
    locked: bool(mr.discussion_locked),
    mergedBy: personOrNull(mr.merged_by ?? mr.merge_user, base),
    closedBy: personOrNull(mr.closed_by, base),
    canMerge: bool(dig(mr, 'user', 'can_merge')),
    subscribed: bool(mr.subscribed),
    sourceProjectId: num(mr.source_project_id),
    targetProjectId: num(mr.target_project_id),
  };
}

/** Who approved, how many approvals are needed, and what the signed-in user may do. */
export interface Approvals {
  approved: boolean;
  required: number;
  left: number;
  approvedBy: Person[];
  userHasApproved: boolean;
  userCanApprove: boolean;
}

export function approvalsOf(json: unknown, base: string): Approvals {
  const by = rows(dig(json, 'approved_by')).map((entry) => personOf(entry.user, base));
  return {
    approved: bool(dig(json, 'approved')),
    required: num(dig(json, 'approvals_required')),
    left: num(dig(json, 'approvals_left')),
    approvedBy: by,
    userHasApproved: bool(dig(json, 'user_has_approved')),
    userCanApprove: bool(dig(json, 'user_can_approve')),
  };
}

export interface CommitView {
  sha: string;
  shortId: string;
  title: string;
  message: string;
  authorName: string;
  authoredAt: string | null;
  url: string | null;
}

export const commitOf = (commit: Node): CommitView => ({
  sha: str(commit.id),
  shortId: str(commit.short_id) || str(commit.id).slice(0, 8),
  title: str(commit.title),
  message: str(commit.message),
  authorName: str(commit.author_name),
  authoredAt: text(commit.authored_date) ?? text(commit.created_at),
  url: text(commit.web_url),
});

export interface FileView {
  path: string;
  oldPath: string;
  status: 'added' | 'deleted' | 'renamed' | 'modified';
  diff: string;
  insertions: number;
  deletions: number;
  /** GitLab left the diff out because the file's change is too large. */
  tooLarge: boolean;
  /** GitLab left the diff out to keep the page small. */
  collapsed: boolean;
}

function statusOf(file: Node): FileView['status'] {
  if (bool(file.new_file)) return 'added';
  if (bool(file.deleted_file)) return 'deleted';
  return bool(file.renamed_file) ? 'renamed' : 'modified';
}

/** The lines a diff adds and removes: GitLab's diff text has no file header, so every + and - line counts. */
export function countLines(diff: string): { insertions: number; deletions: number } {
  let insertions = 0;
  let deletions = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+')) insertions++;
    else if (line.startsWith('-')) deletions++;
  }
  return { insertions, deletions };
}

export function fileOf(file: Node): FileView {
  const diff = str(file.diff);
  const path = str(file.new_path) || str(file.old_path);
  return {
    path,
    oldPath: str(file.old_path) || path,
    status: statusOf(file),
    diff,
    ...countLines(diff),
    tooLarge: bool(file.too_large),
    collapsed: bool(file.collapsed),
  };
}

export interface PipelineView extends PipelineMark {
  iid: number;
  ref: string;
  sha: string;
  source: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export function pipelineViewOf(pipeline: Node): PipelineView | null {
  const mark = pipelineOf(pipeline);
  if (!mark) return null;
  return {
    ...mark,
    iid: num(pipeline.iid),
    ref: str(pipeline.ref),
    sha: str(pipeline.sha),
    source: str(pipeline.source),
    createdAt: text(pipeline.created_at),
    updatedAt: text(pipeline.updated_at),
  };
}

export interface JobView {
  id: number;
  name: string;
  stage: string;
  status: string;
  allowFailure: boolean;
  duration: number | null;
  url: string | null;
}

export const jobOf = (job: Node): JobView => ({
  id: num(job.id),
  name: str(job.name),
  stage: str(job.stage),
  status: str(job.status),
  allowFailure: bool(job.allow_failure),
  duration: typeof job.duration === 'number' ? job.duration : null,
  url: text(job.web_url),
});
