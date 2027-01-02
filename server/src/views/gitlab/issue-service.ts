// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's issues for the issue pages, read and changed by glab on this computer.
import { gitlabEntry, gitlabPage, ISSUE_ACTION_COPY, issueAction } from '@axiboard/shared/gitlab-ci-model';
import { emojiOf, REACTIONS as GITLAB_REACTIONS } from '@axiboard/shared/gitlab-reactions';
import { GITLAB_LOCKED, marksOf, type IssueChange, type IssueEntry, type RepoRef } from '@axiboard/shared/issues-model';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import type { IssueAnswer, IssueCandidatesAnswer, IssueHead, IssueMessage as Note } from '@axiboard/shared/remote/dto-gitlab';
import { defaultFilter } from '@axiboard/shared/gitlab-issue-filter';
import type { Link } from '../../link/link';
import type { ChoiceKind, IssueMessage, IssueRead, IssueService, IssueSide, Option, ReactionChoice, RelatedRequest } from '../forges/issue-service';
import { picturesInMarkdown } from '../forges/pictures';
import { withRemote } from '../forges/repo';
import { answered, type Succeeded } from '../forges/text';
import { gitlabActions } from './issue-actions';
import { gitlabFilter } from './issue-filter';
import { gitlabProject, gitlabStart, type GitlabPlace } from './issue-start';

function optionsOf(answer: Succeeded<IssueCandidatesAnswer>): Option[] {
  if (answer.kind === 'labels') return answer.items.map((item) => ({ id: item.name, title: item.name }));
  if (answer.kind === 'users') return answer.items.map((item) => ({ id: item.id, title: item.login }));
  return answer.items.map((item) => ({ id: item.id, title: item.title }));
}

/** What an issue can be given of a kind; past the first page a name is asked and searched. */
async function options(link: Link, ref: RepoRef, kind: ChoiceKind, name?: () => Promise<string | null>): Promise<Option[]> {
  const read = async (query: { query?: string }) => answered(await link.request('get-gitlab-issue-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...query })), 'The list could not be read.');
  const first = await read({});
  const wanted = first.totalCount > first.items.length ? (await name?.())?.trim() : '';
  return optionsOf(wanted ? await read({ query: wanted }) : first);
}

/** Labels go by what is added and taken away; assignees as the whole new set; a milestone as the one chosen. */
function sidesOf(head: IssueHead): IssueSide[] {
  if (!head.can.write) return [];
  const { number } = head;
  const labels = head.labels.map((one) => one.name);
  const assignees = head.assignees.map((one) => one.id);
  const milestone = head.milestone ? [head.milestone.id] : [];
  const named = labels.map((name) => ({ id: name, title: name }));
  const people = head.assignees.map((one) => ({ id: one.id, title: one.login }));
  const current = head.milestone ? [{ id: head.milestone.id, title: head.milestone.title }] : [];
  const changeLabels = (next: readonly string[]) => {
    const add = next.filter((name) => !labels.includes(name));
    const remove = labels.filter((name) => !next.includes(name));
    return add.length || remove.length ? { kind: 'labels', number, add, remove } : null;
  };
  const same = (next: readonly string[]): boolean => next.length === assignees.length && next.every((id) => assignees.includes(id));
  return [
    { kind: 'labels', name: 'Labels', chosen: labels, held: named, change: changeLabels },
    { kind: 'users', name: 'Assignees', chosen: assignees, held: people, change: (next) => (same(next) ? null : { kind: 'assignees', number, assigneeIds: [...next] }) },
    { kind: 'milestones', name: 'Milestone', chosen: milestone, held: current, single: true, change: ([next]) => (next === milestone[0] ? null : { kind: 'milestone', number, ...(next ? { milestoneId: next } : {}) }) },
  ];
}

function statesOf(head: IssueHead): IssueChange[] {
  const action = issueAction(head);
  if (!action) return [];
  const { title, text, confirm, destructive = false } = ISSUE_ACTION_COPY[action];
  return [{ confirm, title, text, destructive, params: { kind: action, number: head.number } }];
}

const QUOTES_INTERNAL = 'This quotes an internal note, and your comment is not internal: everyone who sees the issue reads it.';

/** The issue a message is of, and where its uploads are. */
interface Page {
  readonly head: IssueHead;
  readonly project: GitlabPlace | null;
}

/** The eight awards, each given or taken back; on the issue, or on the note. */
function reactionsOf({ head }: Page, note: Note, noteId: number | null): ReactionChoice[] {
  if (!note.can.react) return [];
  const { number } = head;
  const on = noteId === null ? {} : { noteId };
  return GITLAB_REACTIONS.map(([name, emoji, words]) => {
    const awardId = note.reactions.find((one) => one.name === name && one.mine)?.mineId;
    const change = awardId ? { kind: 'unreact', number, awardId: Number(awardId), ...on } : { kind: 'react', number, name, ...on };
    return { label: `${emoji} ${words}`, mine: !!awardId, change };
  });
}

function messageOf(page: Page, note: Note, description: boolean): IssueMessage {
  const { number } = page.head;
  const noteId = Number(note.id);
  const { author, url, body } = note;
  const editing = (text: string): Record<string, unknown> => (description ? { kind: 'body', number, body: text } : { kind: 'comment-edit', number, noteId, body: text });
  // The description is the issue's own: who may update the issue may edit it.
  const may = description ? page.head.can.update : note.can.update;
  return {
    author,
    url,
    body,
    quoteNote: note.internal ? QUOTES_INTERNAL : '',
    pictures: picturesInMarkdown(body, page.project),
    hidden: '',
    edit: may ? editing : null,
    remove: !description && note.can.delete ? { kind: 'comment-delete', number, noteId } : null,
    hide: null,
    show: null,
    reactions: reactionsOf(page, note, description ? null : noteId),
  };
}

type Timeline = Extract<IssueAnswer, { ok: true }>['timeline']['items'];

function messagesOf(page: Page, items: Timeline): Map<string, IssueMessage> {
  const notes = items.flatMap((item): [string, IssueMessage][] => (item.kind === 'event' ? [] : [[`m${item.id}`, messageOf(page, item, false)]]));
  return new Map([['description', messageOf(page, page.head.message, true)], ...notes]);
}

/** An entry, with the emoji of its awards, and the author of the issue marked. */
function entryOf(head: IssueHead, item: Timeline[number], at: number): IssueEntry {
  const entry = gitlabEntry(item, at);
  if (entry.kind === 'event' || item.kind === 'event') return entry;
  const reactions = item.reactions.map((one) => `${emojiOf(one.name)} ${one.count}`).join('  ');
  return { ...entry, reactions, marks: `${entry.marks}${marksOf(item.author === head.message.author && 'Author')}` };
}

/** The lines of the sidebar that are only read. */
function factsOf({ weight, confidential }: IssueHead): string[] {
  return [...(typeof weight === 'number' ? [`Weight: ${weight}`] : []), ...(confidential ? ["Confidential: only the project's members can see it"] : [])];
}

function relatedOf({ head, project }: Page): RelatedRequest[] {
  const own = project ? `https://${project.host}/${project.path}/-/` : null;
  return head.relatedMergeRequests.map(({ number, title, state, draft, url }) => ({ number, title, url, state: draft ? `${state}, draft` : state, here: own !== null && url.startsWith(own) }));
}

interface Read {
  readonly head: IssueHead;
  readonly project: GitlabPlace | null;
  readonly items: Timeline;
  readonly hasMore: boolean;
}

/** The notes a page at a time: the issue is the one of the first. */
async function readPages(link: Link, ref: RepoRef, number: number, pages: number): Promise<Read> {
  let head: IssueHead | undefined;
  let project: GitlabPlace | null = null;
  const items: Timeline = [];
  let next: number | null = 1;
  for (let page = 0; page < pages && next !== null; page += 1) {
    const answer: IssueAnswer = answered(await link.request('get-gitlab-issue', ref.projectId, ref.folder, withRemote(ref, { number, page: next })), 'The issue could not be read.');
    head ??= answer.issue;
    project ??= gitlabProject(answer);
    items.push(...answer.timeline.items);
    next = answer.timeline.nextPage;
  }
  if (!head) throw new Error('The issue could not be read.');
  return { head, project, items, hasMore: next !== null };
}

async function read(link: Link, ref: RepoRef, number: number, pages: number): Promise<IssueRead> {
  const { head, project, items, hasMore } = await readPages(link, ref, number, pages);
  const page: Page = { head, project };
  return {
    page: gitlabPage(head),
    entries: items.map((item, at) => entryOf(head, item, at)),
    hasMore,
    comment: head.can.comment ? (body) => ({ kind: 'comment', number, body }) : null,
    locked: head.locked ? GITLAB_LOCKED : '',
    title: head.can.update ? (title) => ({ kind: 'title', number, title }) : null,
    states: statesOf(head),
    sides: sidesOf(head),
    messages: messagesOf(page, items),
    actions: gitlabActions(head),
    facts: factsOf(head),
    related: relatedOf(page),
    start: gitlabStart(project, head, ref.folder),
  };
}

/** The number of the issue GitLab made, 0 when it does not say it. */
function created(answer: unknown): number {
  const { result } = fieldsOf(answer);
  const { iid } = fieldsOf(result);
  return typeof iid === 'number' ? iid : 0;
}

export const gitlabIssues: IssueService = {
  name: 'GitLab',
  filter: gitlabFilter(defaultFilter()),
  read,
  options,
  edit: (link, ref, params) => link.request('edit-gitlab-issue', ref.projectId, ref.folder, withRemote(ref, params)),
  templates: async (link, ref) => {
    const answer = answered(await link.request('get-gitlab-issue-templates', ref.projectId, ref.folder, withRemote(ref, {})), 'The templates could not be read.');
    return {
      templates: answer.templates ?? [],
      create: ({ title, body, labels, assignees, milestone, confidential }) => ({ kind: 'create', title, body, labels: [...labels], assigneeIds: [...assignees], ...(milestone ? { milestoneId: milestone } : {}), ...(confidential ? { confidential: true } : {}) }),
    };
  },
  created,
  submit: 'Create issue',
  confidential: true,
};
