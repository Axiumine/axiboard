// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's issues for the issue pages, read and changed by glab on this computer.
import { gitlabEntry, gitlabLine, gitlabPage, ISSUE_ACTION_COPY, issueAction } from '@axiboard/shared/gitlab-ci-model';
import { countsText, type IssueChange, type RepoRef } from '@axiboard/shared/issues-model';
import type { IssueAnswer, IssueHead } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import type { ChoiceKind, IssueRead, IssueService, IssueSide, Option } from '../forges/issue-service';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';

const UNREADABLE = 'The issues could not be read.';

async function options(link: Link, ref: RepoRef, kind: ChoiceKind): Promise<Option[]> {
  const answer = answered(await link.request('get-gitlab-issue-candidates', ref.projectId, ref.folder, withRemote(ref, { kind })), 'The list could not be read.');
  if (answer.kind === 'labels') return answer.items.map((item) => ({ id: item.name, title: item.name }));
  if (answer.kind === 'users') return answer.items.map((item) => ({ id: item.id, title: item.login }));
  return answer.items.map((item) => ({ id: item.id, title: item.title }));
}

/** Labels go by what is added and taken away; assignees as the whole new set; a milestone as the one chosen. */
function sidesOf(head: IssueHead): IssueSide[] {
  if (!head.can.write) return [];
  const { number } = head;
  const labels = head.labels.map((one) => one.name);
  const assignees = head.assignees.map((one) => one.id);
  const milestone = head.milestone ? [head.milestone.id] : [];
  const changeLabels = (next: readonly string[]) => {
    const add = next.filter((name) => !labels.includes(name));
    const remove = labels.filter((name) => !next.includes(name));
    return add.length || remove.length ? { kind: 'labels', number, add, remove } : null;
  };
  const same = (next: readonly string[]): boolean => next.length === assignees.length && next.every((id) => assignees.includes(id));
  return [
    { kind: 'labels', name: 'Labels', chosen: labels, change: changeLabels },
    { kind: 'users', name: 'Assignees', chosen: assignees, change: (next) => (same(next) ? null : { kind: 'assignees', number, assigneeIds: [...next] }) },
    { kind: 'milestones', name: 'Milestone', chosen: milestone, single: true, change: ([next]) => (next === milestone[0] ? null : { kind: 'milestone', number, ...(next ? { milestoneId: next } : {}) }) },
  ];
}

function statesOf(head: IssueHead): IssueChange[] {
  const action = issueAction(head);
  if (!action) return [];
  const { title, text, confirm, destructive = false } = ISSUE_ACTION_COPY[action];
  return [{ confirm, title, text, destructive, params: { kind: action, number: head.number } }];
}

type Timeline = Extract<IssueAnswer, { ok: true }>['timeline']['items'];

async function read(link: Link, ref: RepoRef, number: number, pages: number): Promise<IssueRead> {
  let head: IssueHead | undefined;
  const items: Timeline = [];
  let next: number | null = 1;
  for (let page = 0; page < pages && next !== null; page += 1) {
    const answer: IssueAnswer = answered(await link.request('get-gitlab-issue', ref.projectId, ref.folder, withRemote(ref, { number, page: next })), 'The issue could not be read.');
    head ??= answer.issue;
    items.push(...answer.timeline.items);
    next = answer.timeline.nextPage;
  }
  if (!head) throw new Error('The issue could not be read.');
  return {
    page: gitlabPage(head),
    entries: items.map(gitlabEntry),
    hasMore: next !== null,
    comment: head.can.comment ? (body) => ({ kind: 'comment', number, body }) : null,
    title: head.can.update ? (title) => ({ kind: 'title', number, title }) : null,
    states: statesOf(head),
    sides: sidesOf(head),
  };
}

export const gitlabIssues: IssueService = {
  name: 'GitLab',
  read,
  options,
  list: async (link, ref, state, after) => {
    const page = typeof after === 'number' ? after : 1;
    const answer = answered(await link.request('get-gitlab-issues', ref.projectId, ref.folder, withRemote(ref, { filter: { state }, page })), UNREADABLE);
    const { remotes, remote, openCount, closedCount } = answer;
    const named = remotes?.map((one) => ({ name: one.name, host: answer.host ?? '', slug: one.slug }));
    return { items: answer.items.map(gitlabLine), next: answer.nextPage, counts: countsText(openCount, closedCount), remotes: named, remote };
  },
  edit: (link, ref, params) => link.request('edit-gitlab-issue', ref.projectId, ref.folder, withRemote(ref, params)),
  templates: async (link, ref) => {
    const answer = answered(await link.request('get-gitlab-issue-templates', ref.projectId, ref.folder, withRemote(ref, {})), 'The templates could not be read.');
    return { templates: answer.templates ?? [], create: ({ title, body, labels }) => ({ kind: 'create', title, body, labels: [...labels] }) };
  },
};
