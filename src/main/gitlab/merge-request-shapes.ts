// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-shapes.ts — GitLab's merge request JSON as the view draws it: a person, a label, a milestone, what
// blocks a merge, a pipeline, and one merge request as a row of the list or as the head of its page. Every field
// may be missing (the tiers and the versions of GitLab differ), so each reader gives the empty value of its type.

import { bool, colorOf, dig, num, rows, str, text } from '../gql-read';
import type { Node } from '../gql-read';
import { isList } from '../../common/unknown-values';

/** A GitLab user as the views draw them. */
export interface Person {
  id: number;
  username: string;
  name: string;
  avatar: string | null;
}

export interface Label {
  name: string;
  /** Six hex digits, without the `#`; empty when GitLab sent only the name. */
  color: string;
  description: string;
}

export interface Milestone {
  id: number;
  iid: number;
  title: string;
  state: string;
  dueDate: string | null;
}

export type Tone = 'ok' | 'wait' | 'blocked' | 'none';

/** What stands between a merge request and its merge. */
export interface Mergeability {
  code: string;
  text: string;
  tone: Tone;
}

export interface PipelineMark {
  id: number;
  status: string;
  url: string | null;
}

/** One merge request as a row of the list; the page's head adds to it. */
export interface MrRow {
  iid: number;
  id: number;
  title: string;
  url: string;
  state: string;
  draft: boolean;
  ref: string;
  author: Person;
  createdAt: string | null;
  updatedAt: string | null;
  mergedAt: string | null;
  closedAt: string | null;
  labels: Label[];
  assignees: Person[];
  reviewers: Person[];
  milestone: Milestone | null;
  sourceBranch: string;
  targetBranch: string;
  comments: number;
  upvotes: number;
  hasConflicts: boolean;
  mergeability: Mergeability;
  pipeline: PipelineMark | null;
  approval: { approved: boolean; left: number } | null;
  sha: string;
}

/** An address on the host: GitLab sends a relative one for what it keeps itself (avatars, uploads) on self-managed hosts. */
export function absolute(url: unknown, base: string): string | null {
  const value = text(url);
  if (!value) return null;
  return value.startsWith('/') && !value.startsWith('//') ? `${base}${value}` : value;
}

export function personOf(node: unknown, base: string): Person {
  return {
    id: num(dig(node, 'id')),
    username: str(dig(node, 'username')),
    name: str(dig(node, 'name')),
    avatar: absolute(dig(node, 'avatar_url'), base),
  };
}

const peopleOf = (list: unknown, base: string): Person[] => rows(list).map((node) => personOf(node, base));

/** A label as the list gives it with its details (an object), or as the merge request gives it (a name). */
export function labelOf(item: unknown): Label {
  if (typeof item === 'string') return { name: item, color: '', description: '' };
  return { name: str(dig(item, 'name')), color: colorOf(str(dig(item, 'color')).replace(/^#/, '')), description: str(dig(item, 'description')) };
}

export const labelsOf = (list: unknown): Label[] => (isList(list) ? list.map(labelOf).filter((label) => label.name) : []);

export function milestoneOf(node: unknown): Milestone | null {
  const title = str(dig(node, 'title'));
  if (!title) return null;
  return { id: num(dig(node, 'id')), iid: num(dig(node, 'iid')), title, state: str(dig(node, 'state')), dueDate: text(dig(node, 'due_date')) };
}

const MERGEABILITY = new Map<string, [text: string, tone: Tone]>([
  ['mergeable', ['Ready to merge', 'ok']],
  ['checking', ['Checking whether it can be merged', 'wait']],
  ['unchecked', ['Checking whether it can be merged', 'wait']],
  ['ci_must_pass', ['The pipeline must succeed', 'blocked']],
  ['ci_still_running', ['The pipeline is still running', 'wait']],
  ['discussions_not_resolved', ['Threads are not resolved', 'blocked']],
  ['draft_status', ['It is a draft', 'blocked']],
  ['not_open', ['It is not open', 'none']],
  ['not_approved', ['It needs approval', 'blocked']],
  ['need_rebase', ['It needs a rebase', 'blocked']],
  ['conflict', ['It has conflicts', 'blocked']],
  ['blocked_status', ['Another merge request blocks it', 'blocked']],
  ['external_status_checks', ['External checks are not done', 'wait']],
  ['jira_association', ['It needs a linked Jira issue', 'blocked']],
  ['requested_changes', ['Changes were requested', 'blocked']],
  ['approvals_syncing', ['Approvals are syncing', 'wait']],
  ['merge_request_blocked', ['It is blocked', 'blocked']],
  ['security_policy_violations', ['A security policy blocks it', 'blocked']],
  ['security_policy_evaluation', ['A security policy is being checked', 'wait']],
  ['title_regex', ['Its title does not follow the rule', 'blocked']],
  ['merge_time', ['It waits for its merge time', 'wait']],
  ['locked_paths', ['It changes locked files', 'blocked']],
  ['locked_lfs_files', ['It changes locked files', 'blocked']],
  ['commits_status', ['The source branch has no new commits to merge', 'blocked']],
]);

/** What `merge_status` says when the server sends no detailed status (before GitLab 15.6). */
const OLD_STATUS: Record<string, string> = { can_be_merged: 'mergeable', cannot_be_merged: 'conflict', checking: 'checking', unchecked: 'unchecked', cannot_be_merged_recheck: 'checking' };

/** What blocks the merge, in words, from `detailed_merge_status` (or, on an older GitLab, `merge_status`). */
export function mergeabilityOf(mr: unknown): Mergeability {
  const detailed = str(dig(mr, 'detailed_merge_status'));
  const code = detailed || OLD_STATUS[str(dig(mr, 'merge_status'))] || '';
  const known = MERGEABILITY.get(code);
  if (known) return { code, text: known[0], tone: known[1] };
  return { code, text: code ? code.replace(/_/g, ' ') : '', tone: 'none' };
}

export function pipelineOf(node: unknown): PipelineMark | null {
  const status = str(dig(node, 'status'));
  if (!status) return null;
  return { id: num(dig(node, 'id')), status, url: text(dig(node, 'web_url')) };
}

const isDraft = (mr: unknown): boolean => bool(dig(mr, 'draft')) || bool(dig(mr, 'work_in_progress'));

/** One merge request as a row. `base` is `https://host`, for what GitLab addresses relatively. */
export function rowOf(mr: Node, base: string): MrRow {
  return {
    iid: num(mr.iid),
    id: num(mr.id),
    title: str(mr.title),
    url: str(mr.web_url),
    state: str(mr.state) || 'opened',
    draft: isDraft(mr),
    ref: str(dig(mr, 'references', 'full')) || `!${num(mr.iid)}`,
    author: personOf(mr.author, base),
    createdAt: text(mr.created_at),
    updatedAt: text(mr.updated_at),
    mergedAt: text(mr.merged_at),
    closedAt: text(mr.closed_at),
    labels: labelsOf(mr.labels),
    assignees: peopleOf(mr.assignees, base),
    reviewers: peopleOf(mr.reviewers, base),
    milestone: milestoneOf(mr.milestone),
    sourceBranch: str(mr.source_branch),
    targetBranch: str(mr.target_branch),
    comments: num(mr.user_notes_count),
    upvotes: num(mr.upvotes),
    hasConflicts: bool(mr.has_conflicts),
    mergeability: mergeabilityOf(mr),
    pipeline: pipelineOf(mr.head_pipeline) ?? pipelineOf(mr.pipeline),
    approval: null,
    sha: str(mr.sha),
  };
}

/** `https://host` for the addresses GitLab gives relatively. */
export const baseOf = (host: string): string => `https://${host}`;
