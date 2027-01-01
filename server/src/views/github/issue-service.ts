// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's issues for the issue pages, read and changed by gh on this computer.
import { GITHUB_QUERIES, githubChanges, githubEntry, githubPage, ISSUE_REACTIONS, ISSUE_ROLES, lockedWords, marksOf, mayComment, type IssueEntry, type RepoRef } from '@axiboard/shared/issues-model';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import type { GithubIssueDetailAnswer, GithubIssueHead } from '@axiboard/shared/remote/dto-issues';
import type { PullRequestMessage } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import type { ChoiceKind, IssueMessage, IssueRead, IssueService, IssueSide, Option, ReactionChoice } from '../forges/issue-service';
import { picturesInHtml } from '../forges/pictures';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';
import { githubActions } from './issue-actions';
import { githubFilter } from './issue-filter';
import { githubStart } from './issue-start';

function changes(before: readonly string[], after: readonly string[]): { add: string[]; remove: string[] } | null {
  const add = after.filter((id) => !before.includes(id));
  const remove = before.filter((id) => !after.includes(id));
  return add.length || remove.length ? { add, remove } : null;
}

function listSide(head: GithubIssueHead, kind: 'labels' | 'users', held: readonly Option[]): IssueSide {
  const chosen = held.map((one) => one.id);
  const name = kind === 'labels' ? 'Labels' : 'Assignees';
  const change = (next: readonly string[]) => {
    const difference = changes(chosen, next);
    return difference && { kind: kind === 'labels' ? 'labels' : 'assignees', issueId: head.id, ...difference };
  };
  return { kind, name, chosen, held, change };
}

function milestoneSide(head: GithubIssueHead): IssueSide {
  const held = head.milestone ? [{ id: head.milestone.id, title: head.milestone.title }] : [];
  const chosen = held.map((one) => one.id);
  const change = ([next]: readonly string[]) => (next === chosen[0] ? null : { kind: 'milestone', issueId: head.id, ...(next ? { milestoneId: next } : {}) });
  return { kind: 'milestones', name: 'Milestone', chosen, held, single: true, change };
}

function sidesOf(head: GithubIssueHead): IssueSide[] {
  const named = head.labels.map((one) => ({ id: one.id, title: one.name }));
  const people = head.assignees.map((one) => ({ id: one.id, title: one.login }));
  const labels = head.can.label ? [listSide(head, 'labels', named)] : [];
  const rest = head.can.write ? [listSide(head, 'users', people), milestoneSide(head)] : [];
  return [...labels, ...rest];
}

function reactionsOf(message: PullRequestMessage): ReactionChoice[] {
  if (!message.can.react) return [];
  return ISSUE_REACTIONS.map(([content, emoji, name]) => {
    const mine = message.reactions.some((one) => one.content === content && one.mine);
    return { label: `${emoji} ${name}`, mine, change: { kind: mine ? 'unreact' : 'react', subjectId: message.id, content } };
  });
}

/** What a comment offers and the description does not: hiding it or showing it again, and deleting it. */
function commentOnly(message: PullRequestMessage): Pick<IssueMessage, 'remove' | 'hide' | 'show'> {
  const { id, can, minimized } = message;
  return {
    remove: can.delete ? { kind: 'comment-delete', type: 'issue', id } : null,
    hide: can.minimize && !minimized ? (reason) => ({ kind: 'comment-hide', id, reason }) : null,
    show: can.minimize && minimized ? { kind: 'comment-unhide', id } : null,
  };
}

function messageOf(message: PullRequestMessage, issueId: string | null): IssueMessage {
  const { id, author, url, body, minimized, can } = message;
  const editing = (text: string): Record<string, unknown> => (issueId === null ? { kind: 'comment-edit', type: 'issue', id, body: text } : { kind: 'body', issueId, body: text });
  const only = issueId === null ? commentOnly(message) : { remove: null, hide: null, show: null };
  return { author, url, body, quoteNote: '', pictures: picturesInHtml(message.bodyHtml), hidden: minimized ?? '', edit: can.update ? editing : null, reactions: reactionsOf(message), ...only };
}

type Item = NonNullable<GithubIssueDetailAnswer['timeline']>['items'][number];

/** The description's message and each comment's, by the key of its entry. */
function messagesOf(head: GithubIssueHead, items: readonly Item[]): Map<string, IssueMessage> {
  const comments = items.flatMap((item): [string, IssueMessage][] => (item.kind === 'event' ? [] : [[`m${item.id}`, messageOf(item, null)]]));
  const description: [string, IssueMessage][] = head.message ? [['description', messageOf(head.message, head.id)]] : [];
  return new Map([...description, ...comments]);
}

/** An entry, with who wrote a comment: the issue's author, or what they are to the repository. */
function entryOf(head: GithubIssueHead, item: Item, at: number): IssueEntry {
  const entry = githubEntry(item, at);
  return entry.kind === 'comment' && item.kind !== 'event' ? { ...entry, marks: `${entry.marks}${marksOf(item.author === head.message?.author && 'Author', ISSUE_ROLES[item.association])}` } : entry;
}

function participantsOf({ participants }: GithubIssueHead): string[] {
  const { items, totalCount } = participants;
  if (!items.length) return [];
  const all = totalCount > items.length ? ` (${totalCount} in all)` : '';
  return [`Participants: ${items.map((person) => person.login).join(', ')}${all}`];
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
  const items = pages.flatMap((page) => page.timeline?.items ?? []);
  return {
    page: githubPage(head),
    entries: items.map((item, at) => entryOf(head, item, at)),
    hasMore,
    comment: mayComment(head) ? (body) => ({ kind: 'comment', issueId: id, body }) : null,
    locked: head.locked ? lockedWords(head) : '',
    title: head.can.update ? (title) => ({ kind: 'title', issueId: id, title }) : null,
    states: githubChanges(head),
    sides: sidesOf(head),
    messages: messagesOf(head, items),
    actions: githubActions(head),
    facts: participantsOf(head),
    related: [],
    start: githubStart(head, ref.folder),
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

/** The number createIssue answers, 0 when it does not. */
function created(answer: unknown): number {
  const { result } = fieldsOf(answer);
  const { createIssue } = fieldsOf(result);
  const { issue } = fieldsOf(createIssue);
  const { number } = fieldsOf(issue);
  return typeof number === 'number' ? number : 0;
}

export const githubIssues: IssueService = {
  name: 'GitHub',
  filter: githubFilter(GITHUB_QUERIES.opened),
  read,
  edit: (link, ref, params) => link.request('edit-issue', ref.projectId, ref.folder, withRemote(ref, params)),
  options,
  templates: async (link, ref) => {
    const answer = answered(await link.request('get-issue-templates', ref.projectId, ref.folder, withRemote(ref, {})), 'The templates could not be read.');
    const repositoryId = answer.repoId;
    return {
      templates: answer.templates ?? [],
      create: ({ title, body, labels, assignees, milestone }) => ({ kind: 'create', repositoryId, title, body, labelIds: [...labels], assigneeIds: [...assignees], ...(milestone ? { milestoneId: milestone } : {}) }),
    };
  },
  created,
  submit: 'Submit new issue',
  confidential: false,
};
