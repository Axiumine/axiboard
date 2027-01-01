// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The issues of a repository as they are shown, whichever service they are on: a row of the list, the head of an issue's
// page, and an entry of its timeline. GitHub's answers are put in this shape here, GitLab's in gitlab-ci-model.ts. Pure.
import { REACTIONS } from './pulls-detail-model';
import type { GithubIssueDetailAnswer, GithubIssueEvent, GithubIssueHead, GithubIssueRow } from './remote/dto-issues';

/** Where a view reads: the project, the folder of its repository, the remote chosen there (none: the default). */
type RepoRef = { projectId: string; folder: string; remote: string | undefined };

const ISSUE_STATES = [
  { key: 'opened', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
] as const;

type IssueState = (typeof ISSUE_STATES)[number]['key'];

/** GitHub's search for each state (get-issues takes its syntax); both states are a search that names none. */
const GITHUB_QUERIES: Record<IssueState, string> = { opened: 'is:open', closed: 'is:closed', all: '' };

type Label = { name: string; color: string };

/** A row of the list. */
type IssueLine = {
  number: number;
  title: string;
  open: boolean;
  author: string;
  at: string | null;
  comments: number;
  assignees: string[];
  labels: Label[];
  confidential: boolean;
};

/** The head of an issue's page: its facts are the lines under its labels (assignees, milestone, due date). */
type IssuePage = {
  number: number;
  title: string;
  url: string;
  open: boolean;
  confidential: boolean;
  /** "#12 · ann", what comes before how long ago it was opened, and what comes after. */
  byline: string;
  marks: string;
  createdAt: string | null;
  labels: Label[];
  facts: string[];
  body: string;
};

/** A comment, or one line for an event. */
type IssueEntry = { kind: 'comment'; key: string; byline: string; at: string | null; marks: string; body: string; reactions: string } | { kind: 'event'; key: string; text: string; at: string | null };

/** Marks joined as they follow a time: " · edited · locked", or nothing. */
function marksOf(...marks: (string | false | null | undefined)[]): string {
  return marks
    .filter(Boolean)
    .map((mark) => ` · ${mark}`)
    .join('');
}

/** The lines under an issue's labels. */
function factsOf(assignees: readonly { login: string }[], milestone: string | undefined, due?: string | null): string[] {
  const facts: string[] = [];
  if (assignees.length) facts.push(`Assigned to ${assignees.map((person) => person.login).join(', ')}`);
  if (milestone) facts.push(`Milestone: ${milestone}`);
  if (due) facts.push(`Due ${due}`);
  return facts;
}

// --- GitHub ---

function githubLine(row: GithubIssueRow): IssueLine {
  return {
    number: row.number,
    title: row.title,
    open: row.state === 'OPEN',
    author: row.author,
    at: row.updatedAt ?? row.createdAt,
    comments: row.comments,
    assignees: row.assignees.map((person) => person.login),
    labels: row.labels,
    confidential: false,
  };
}

const CLOSED_AS: Record<string, string> = { NOT_PLANNED: 'closed as not planned', DUPLICATE: 'closed as a duplicate' };

function githubPage(head: GithubIssueHead): IssuePage {
  return {
    number: head.number,
    title: head.title,
    url: head.url,
    open: head.state === 'OPEN',
    confidential: false,
    byline: `#${head.number} · ${head.message?.author || 'ghost'}`,
    marks: marksOf(head.state === 'CLOSED' && CLOSED_AS[head.stateReason ?? ''], head.pinned && 'pinned', head.locked && 'locked'),
    createdAt: head.createdAt,
    labels: head.labels,
    facts: factsOf(head.assignees, head.milestone?.title),
    body: head.message?.body ?? '',
  };
}

const CLOSED_WORDS: Record<string, string> = { completed: 'closed this as completed', 'not-planned': 'closed this as not planned', duplicate: 'closed this as a duplicate' };

const assigned = (event: GithubIssueEvent): string => (event.subject === event.actor ? 'self-assigned this' : `assigned ${event.subject ?? ''}`);
function referenced(event: GithubIssueEvent): string {
  const to = event.to ? ` ${event.to}` : '';
  const closes = event.willClose ? ' (it will close this issue)' : '';
  return `mentioned this in ${event.subject ?? ''}${to}${closes}`;
}

/** What each event says after who did it, in the desktop's words (views/issues/Timeline.tsx). */
const EVENT_WORDS: Partial<Record<string, (event: GithubIssueEvent) => string>> = {
  labeled: (event) => `added the ${event.label?.name ?? ''} label`,
  unlabeled: (event) => `removed the ${event.label?.name ?? ''} label`,
  assigned,
  unassigned: (event) => `unassigned ${event.subject ?? ''}`,
  renamed: (event) => `changed the title from ${event.from ?? ''} to ${event.to ?? ''}`,
  closed: (event) => CLOSED_WORDS[event.message ?? ''] ?? 'closed this',
  reopened: () => 'reopened this',
  milestoned: (event) => `added this to the ${event.subject ?? ''} milestone`,
  demilestoned: (event) => `removed this from the ${event.subject ?? ''} milestone`,
  locked: (event) => `locked this as ${event.message || 'resolved'} and limited the conversation to collaborators`,
  unlocked: () => 'unlocked this conversation',
  pinned: () => 'pinned this issue',
  unpinned: () => 'unpinned this issue',
  referenced,
};

type GithubEntry = NonNullable<GithubIssueDetailAnswer['timeline']>['items'][number];

/** An entry of a GitHub issue's timeline. A comment somebody hid says why in place of its text, as GitHub does. */
function githubEntry(item: GithubEntry, at: number): IssueEntry {
  if (item.kind === 'event') {
    const words = EVENT_WORDS[item.type]?.(item) ?? item.type.replace(/-/g, ' ');
    return { kind: 'event', key: `e${at}`, text: `${item.actor} ${words}`, at: item.createdAt };
  }
  return {
    kind: 'comment',
    key: `m${item.id}`,
    byline: item.author,
    at: item.createdAt,
    marks: marksOf(item.editedAt && 'edited'),
    body: item.minimized ? `*This comment was hidden: ${item.minimized.replace(/[-_]/g, ' ')}.*` : item.body,
    reactions: item.reactions.map((reaction) => `${REACTIONS.find((known) => known.content === reaction.content)?.emoji ?? reaction.content} ${reaction.count}`).join('  '),
  };
}

/** Who may comment: anyone who reads the issue, and only those who may write once its conversation is locked. */
const mayComment = (head: GithubIssueHead): boolean => !head.locked || head.can.write;

/** A change that closes or opens the issue again: the button, the question, what edit-issue gets. */
type IssueChange = { confirm: string; title: string; text: string; destructive: boolean; params: Record<string, unknown> };

/** The changes an issue's button offers, when the account may do them: closing asks why, as GitHub does. */
function githubChanges(head: GithubIssueHead): IssueChange[] {
  if (head.state === 'CLOSED') {
    return head.can.reopen ? [{ confirm: 'Reopen', title: 'Reopen issue', text: 'It is open again.', destructive: false, params: { kind: 'reopen', issueId: head.id } }] : [];
  }
  if (!head.can.close) return [];
  return [
    { confirm: 'As completed', title: 'Close issue', text: 'It is closed. It can be reopened.', destructive: true, params: { kind: 'close', issueId: head.id, reason: 'COMPLETED' } },
    { confirm: 'As not planned', title: 'Close issue', text: 'It is closed. It can be reopened.', destructive: true, params: { kind: 'close', issueId: head.id, reason: 'NOT_PLANNED' } },
  ];
}

// --- What an issue's page offers, in the desktop's order and words ---

/** The eight reactions of GitHub, as its issue page names them. */
const ISSUE_REACTIONS: readonly [content: string, emoji: string, name: string][] = [
  ['THUMBS_UP', '👍', '+1'],
  ['THUMBS_DOWN', '👎', '-1'],
  ['LAUGH', '😄', 'Laugh'],
  ['HOORAY', '🎉', 'Hooray'],
  ['CONFUSED', '😕', 'Confused'],
  ['HEART', '❤️', 'Heart'],
  ['ROCKET', '🚀', 'Rocket'],
  ['EYES', '👀', 'Eyes'],
];

/** The awards GitLab's menu offers, by name: the emoji and the words. */
const GITLAB_REACTIONS: readonly [name: string, emoji: string, words: string][] = [
  ['thumbsup', '👍', '+1'],
  ['thumbsdown', '👎', '-1'],
  ['smile', '😄', 'Smile'],
  ['tada', '🎉', 'Tada'],
  ['confused', '😕', 'Confused'],
  ['heart', '❤️', 'Heart'],
  ['rocket', '🚀', 'Rocket'],
  ['eyes', '👀', 'Eyes'],
];

/** The emoji of an award, or its name between colons when it is not one of the menu's. */
const emojiOf = (name: string): string => GITLAB_REACTIONS.find(([known]) => known === name)?.[1] ?? `:${name}:`;

/** Why a comment of an issue is hidden. */
const ISSUE_HIDE_REASONS: readonly [reason: string, label: string][] = [
  ['SPAM', 'Spam'],
  ['ABUSE', 'Abuse'],
  ['OFF_TOPIC', 'Off topic'],
  ['OUTDATED', 'Outdated'],
  ['DUPLICATE', 'Duplicate'],
  ['RESOLVED', 'Resolved'],
];

/** Why a conversation is locked; null is no reason. */
const ISSUE_LOCK_REASONS: readonly [reason: string | null, label: string][] = [
  ['OFF_TOPIC', 'Off topic'],
  ['RESOLVED', 'Resolved'],
  ['SPAM', 'Spam'],
  ['TOO_HEATED', 'Too heated'],
  [null, 'No reason'],
];

/** What the author of a message is to the repository, when GitHub says it. */
const ISSUE_ROLES: Record<string, string> = {
  OWNER: 'Owner',
  MEMBER: 'Member',
  COLLABORATOR: 'Collaborator',
  CONTRIBUTOR: 'Contributor',
  FIRST_TIME_CONTRIBUTOR: 'First-time contributor',
  FIRST_TIMER: 'First-timer',
};

/** A locked conversation takes comments from those who may write only. */
function lockedWords(head: { lockReason: string | null }): string {
  const why = head.lockReason ? ` as ${head.lockReason}` : '';
  return `This conversation is locked${why}: only collaborators can comment.`;
}

const GITLAB_LOCKED = "This discussion is locked: only the project's members can comment.";

/** `](/uploads/…)` made whole: the files of a GitLab project's issues are at `https://host/group/project/uploads/…`. */
function wholeUploads(text: string, base: { host: string; path: string }): string {
  return text.replace(/]\(\/uploads\//g, `](https://${base.host}/${base.path}/uploads/`);
}

/** "12 open, 30 closed", as far as the counts are known. */
function countsText(open: number | null | undefined, closed: number | null | undefined): string {
  if (open === null || open === undefined) return '';
  return closed === null || closed === undefined ? `${open} open` : `${open} open, ${closed} closed`;
}

/** What a change did or is doing, as a line over the pages of a project. */
type Notice = { kind: 'busy' | 'ok' | 'error'; text: string };

/** How long a line that says something was done stays over the pages of the project. */
const NOTICE_MS = 6000;

export {
  ISSUE_REACTIONS,
  GITLAB_REACTIONS,
  emojiOf,
  ISSUE_HIDE_REASONS,
  ISSUE_LOCK_REASONS,
  ISSUE_ROLES,
  lockedWords,
  GITLAB_LOCKED,
  wholeUploads,
  type RepoRef,
  ISSUE_STATES,
  type IssueState,
  GITHUB_QUERIES,
  type IssueLine,
  type IssuePage,
  type IssueEntry,
  marksOf,
  factsOf,
  githubLine,
  githubPage,
  githubEntry,
  mayComment,
  type IssueChange,
  githubChanges,
  countsText,
  type Notice,
  NOTICE_MS,
};
