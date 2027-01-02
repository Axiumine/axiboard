// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the issue views need of a service: GitHub's and GitLab's issues are shown and changed by the same pages.
import type { IssueChange, IssueEntry, IssueLine, IssuePage, IssueState, RepoRef } from '@axiboard/shared/issues-model';
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import type { Changed } from './hooks';
import type { PictureRef } from './pictures';
import type { StartItem } from './start-session';

/** Where the next page starts: GitHub's cursor or GitLab's number. */
export type Cursor = string | number | null;

export interface Remotes {
  readonly remotes?: GitHubRemote[] | undefined;
  readonly remote?: string | undefined;
}

/** A row of the list, with what only this list names. */
export interface ListedIssue extends IssueLine {
  readonly url: string;
  /** The milestone's title, '' for none. */
  readonly milestone: string;
  /** What a session started on it is about; null where the forge does not say which project it is. */
  readonly start: StartItem | null;
}

export interface IssueListing extends Remotes {
  readonly items: ListedIssue[];
  readonly next: Cursor;
  /** "12 open, 30 closed", as far as they are known. */
  readonly counts: string;
}

/** The search and the filter menus of a list, as the service has them: each change of them is another one. */
export interface ListFilter {
  /** Tells one list from another. */
  readonly key: string;
  readonly state: IssueState;
  /** What narrows or orders the list beyond its state, in words; '' while nothing does. */
  readonly shown: string;
  readonly withState: (state: IssueState) => ListFilter;
  readonly cleared: () => ListFilter;
  readonly list: (link: Link, ref: RepoRef, after: Cursor) => Promise<IssueListing>;
  /** Asks the words to search for; null when nothing changes. */
  readonly search: (dialogs: Dialogs) => Promise<ListFilter | null>;
  /** The filter menus and the sort; null when nothing changes. */
  readonly choose: (link: Link, ref: RepoRef, dialogs: Dialogs) => Promise<ListFilter | null>;
}

export type ChoiceKind = 'labels' | 'users' | 'milestones';
export interface Option {
  /** What the change sends: an id, or a label's name on GitLab. */
  readonly id: string;
  readonly title: string;
}

/** One reaction of the menu, and the change that gives it, or takes it back when it is the account's. */
export interface ReactionChoice {
  readonly label: string;
  readonly mine: boolean;
  readonly change: Record<string, unknown>;
}

/** The description or a comment, with what the account may do with it, each as the change to send. */
export interface IssueMessage {
  readonly author: string;
  readonly url: string;
  readonly body: string;
  /** What the writer of a quote of it is told, '' for nothing. */
  readonly quoteNote: string;
  readonly pictures: readonly PictureRef[];
  /** Why it is hidden, '' while it is not. */
  readonly hidden: string;
  readonly edit: ((body: string) => Record<string, unknown>) | null;
  readonly remove: Record<string, unknown> | null;
  readonly hide: ((reason: string) => Record<string, unknown>) | null;
  readonly show: Record<string, unknown> | null;
  readonly reactions: readonly ReactionChoice[];
}

/** What else may be done to the issue: lock, pin, delete, due date, confidential. */
export interface IssueAction {
  readonly title: string;
  /** Asks what it takes, and the yes where the desktop asks one; null when left. */
  readonly ask: (dialogs: Dialogs) => Promise<Record<string, unknown> | null>;
  /** The issue is gone after it. */
  readonly gone?: boolean;
}

/** A merge request that mentions the issue. */
export interface RelatedRequest {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly url: string;
  /** It is of the same project, whose page of it can be opened. */
  readonly here: boolean;
}

/** An issue read: its head, its timeline so far, and what the account may do, each as the change to send. */
export interface IssueRead {
  readonly page: IssuePage;
  readonly entries: IssueEntry[];
  readonly hasMore: boolean;
  readonly comment: ((body: string) => Record<string, unknown>) | null;
  /** What is said of a locked conversation, '' while it is not locked and may be commented. */
  readonly locked: string;
  readonly title: ((title: string) => Record<string, unknown>) | null;
  readonly states: readonly IssueChange[];
  /** The sidebar the account may change: which ids are chosen now, and the change that the new choice makes. */
  readonly sides: readonly IssueSide[];
  /** By the key of the entry; the description's is 'description'. */
  readonly messages: ReadonlyMap<string, IssueMessage>;
  readonly actions: readonly IssueAction[];
  /** The lines of the sidebar that are only read: participants, weight, confidentiality. */
  readonly facts: readonly string[];
  readonly related: readonly RelatedRequest[];
  readonly start: StartItem | null;
}

export interface IssueSide {
  readonly kind: ChoiceKind;
  readonly name: string;
  readonly chosen: readonly string[];
  /** The chosen ones by name: a forge that gives its first choices only may not list them. */
  readonly held: readonly Option[];
  /** One only, as a milestone. */
  readonly single?: boolean;
  /** null when nothing changes. */
  readonly change: (chosen: readonly string[]) => Record<string, unknown> | null;
}

export interface IssueDraft {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  /** '' for none. */
  readonly milestone: string;
  readonly confidential: boolean;
}

export interface IssueTemplates {
  readonly templates: readonly { name: string; title: string; about: string; body: string }[];
  /** The change that makes the issue. */
  readonly create: (draft: IssueDraft) => Record<string, unknown>;
}

export interface IssueService {
  readonly name: 'GitHub' | 'GitLab';
  /** The one a list starts with: the open issues, newest first. */
  readonly filter: ListFilter;
  /** The issue and `pages` pages of its timeline. */
  readonly read: (link: Link, ref: RepoRef, number: number, pages: number) => Promise<IssueRead>;
  readonly edit: (link: Link, ref: RepoRef, params: Record<string, unknown>) => Promise<Changed>;
  /** `name` asks what to look for, when the forge has more than it gives at once. */
  readonly options: (link: Link, ref: RepoRef, kind: ChoiceKind, name?: () => Promise<string | null>) => Promise<Option[]>;
  readonly templates: (link: Link, ref: RepoRef) => Promise<IssueTemplates>;
  /** The number of the issue a `create` made, 0 when the answer does not say it. */
  readonly created: (answer: unknown) => number;
  /** What the button of a new issue says. */
  readonly submit: string;
  /** Whether a new issue can be confidential. */
  readonly confidential: boolean;
}

/** What a new choice adds to the chosen ones and takes away; null when nothing changes. */
export function listChanges(before: readonly string[], after: readonly string[]): { add: string[]; remove: string[] } | null {
  const add = after.filter((id) => !before.includes(id));
  const remove = before.filter((id) => !after.includes(id));
  return add.length || remove.length ? { add, remove } : null;
}
