// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's issues for the issue pages, read and changed by gh on this computer.
import { countsText, GITHUB_QUERIES, githubChanges, githubEntry, githubLine, githubPage, mayComment } from '@axiboard/shared/issues-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { GithubIssueDetailAnswer, GithubIssueHead } from '@axiboard/shared/remote/dto-issues';
import type { Link } from '../../link/link';
import type { ChoiceKind, IssueRead, IssueService, IssueSide, Option } from '../forges/issue-service';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';

const UNREADABLE = 'The issues could not be read.';

function changes(before: readonly string[], after: readonly string[]): { add: string[]; remove: string[] } | null {
  const add = after.filter((id) => !before.includes(id));
  const remove = before.filter((id) => !after.includes(id));
  return add.length || remove.length ? { add, remove } : null;
}

function listSide(head: GithubIssueHead, kind: 'labels' | 'users', chosen: string[]): IssueSide {
  const name = kind === 'labels' ? 'Labels' : 'Assignees';
  const change = (next: readonly string[]) => {
    const difference = changes(chosen, next);
    return difference && { kind: kind === 'labels' ? 'labels' : 'assignees', issueId: head.id, ...difference };
  };
  return { kind, name, chosen, change };
}

function milestoneSide(head: GithubIssueHead): IssueSide {
  const chosen = head.milestone ? [head.milestone.id] : [];
  const change = ([next]: readonly string[]) => (next === chosen[0] ? null : { kind: 'milestone', issueId: head.id, ...(next ? { milestoneId: next } : {}) });
  return { kind: 'milestones', name: 'Milestone', chosen, single: true, change };
}

function sidesOf(head: GithubIssueHead): IssueSide[] {
  const labels = head.can.label
    ? [
        listSide(
          head,
          'labels',
          head.labels.map((one) => one.id),
        ),
      ]
    : [];
  const rest = head.can.write
    ? [
        listSide(
          head,
          'users',
          head.assignees.map((one) => one.id),
        ),
        milestoneSide(head),
      ]
    : [];
  return [...labels, ...rest];
}

async function readPage(link: Link, ref: RepoRef, number: number, after: string | null): Promise<GithubIssueDetailAnswer> {
  return answered(await link.request('get-issue', ref.projectId, ref.folder, withRemote(ref, { number, after })), 'The issue could not be read.');
}

const nextOf = ({ timeline }: GithubIssueDetailAnswer): string | null => (timeline?.hasNextPage ? timeline.endCursor : null);

/** The first page, which alone has the issue's head, all the pages read, and whether there are more. */
async function readPages(link: Link, ref: RepoRef, number: number, count: number): Promise<{ first: GithubIssueDetailAnswer; pages: GithubIssueDetailAnswer[]; hasMore: boolean }> {
  const first = await readPage(link, ref, number, null);
  const pages = [first];
  let after = nextOf(first);
  while (pages.length < count && after !== null) {
    const page = await readPage(link, ref, number, after);
    pages.push(page);
    after = nextOf(page);
  }
  return { first, pages, hasMore: after !== null };
}

async function read(link: Link, ref: RepoRef, number: number, count: number): Promise<IssueRead> {
  const { first, pages, hasMore } = await readPages(link, ref, number, count);
  const head = first.issue;
  if (!head) throw new Error('The issue could not be read.');
  const id = head.id;
  return {
    page: githubPage(head),
    entries: pages.flatMap((page) => page.timeline?.items ?? []).map(githubEntry),
    hasMore,
    comment: mayComment(head) ? (body) => ({ kind: 'comment', issueId: id, body }) : null,
    title: head.can.update ? (title) => ({ kind: 'title', issueId: id, title }) : null,
    states: githubChanges(head),
    sides: sidesOf(head),
  };
}

/** What a side of the sidebar can be given. People are known by their login; past the first page a name is asked. */
async function options(link: Link, ref: RepoRef, kind: ChoiceKind, name?: () => Promise<string | null>): Promise<Option[]> {
  const read = async (query: { query?: string }) => answered(await link.request('get-issue-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...query })), 'The list could not be read.');
  const rows = (answer: Awaited<ReturnType<typeof read>>): Option[] => (answer.items ?? []).map((item) => ({ id: item.id, title: item.login || item.name || item.title || item.id }));
  const first = await read({});
  const all = first.totalCount === undefined || first.totalCount <= rows(first).length;
  const wanted = all ? '' : (await name?.())?.trim();
  return rows(wanted ? await read({ query: wanted }) : first);
}

export const githubIssues: IssueService = {
  name: 'GitHub',
  read,
  list: async (link, ref, state, after) => {
    const answer = answered(await link.request('get-issues', ref.projectId, ref.folder, withRemote(ref, { query: GITHUB_QUERIES[state], after: typeof after === 'string' ? after : null })), UNREADABLE);
    const { remotes, remote, openCount, closedCount } = answer;
    return { items: (answer.items ?? []).map(githubLine), next: answer.hasNextPage ? (answer.endCursor ?? null) : null, counts: countsText(openCount, closedCount), remotes, remote };
  },
  edit: (link, ref, params) => link.request('edit-issue', ref.projectId, ref.folder, withRemote(ref, params)),
  options,
  templates: async (link, ref) => {
    const answer = answered(await link.request('get-issue-templates', ref.projectId, ref.folder, withRemote(ref, {})), 'The templates could not be read.');
    const repositoryId = answer.repoId;
    return { templates: answer.templates ?? [], create: ({ title, body, labels }) => ({ kind: 'create', repositoryId, title, body, labelIds: [...labels] }) };
  },
};
