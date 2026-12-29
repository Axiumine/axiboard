// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the issue views need of a service: GitHub's and GitLab's issues are shown and changed by the same pages.
import type { IssueChange, IssueEntry, IssueLine, IssuePage, IssueState, RepoRef } from '@axiboard/shared/issues-model';
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import type { Changed } from './hooks';

/** Where the next page starts: GitHub's cursor or GitLab's number. */
export type Cursor = string | number | null;

export interface Remotes {
  readonly remotes?: GitHubRemote[] | undefined;
  readonly remote?: string | undefined;
}

export interface IssueListing extends Remotes {
  readonly items: IssueLine[];
  readonly next: Cursor;
  /** "12 open, 30 closed", as far as they are known. */
  readonly counts: string;
}

export type ChoiceKind = 'labels' | 'users' | 'milestones';
export interface Option {
  /** What the change sends: an id, or a label's name on GitLab. */
  readonly id: string;
  readonly title: string;
}

/** An issue read: its head, its timeline so far, and what the account may do, each as the change to send. */
export interface IssueRead {
  readonly page: IssuePage;
  readonly entries: IssueEntry[];
  readonly hasMore: boolean;
  readonly comment: ((body: string) => Record<string, unknown>) | null;
  readonly title: ((title: string) => Record<string, unknown>) | null;
  readonly states: readonly IssueChange[];
  /** The sidebar the account may change: which ids are chosen now, and the change that the new choice makes. */
  readonly sides: readonly IssueSide[];
}

export interface IssueSide {
  readonly kind: ChoiceKind;
  readonly name: string;
  readonly chosen: readonly string[];
  /** One only, as a milestone. */
  readonly single?: boolean;
  /** null when nothing changes. */
  readonly change: (chosen: readonly string[]) => Record<string, unknown> | null;
}

export interface IssueDraft {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}

export interface IssueTemplates {
  readonly templates: readonly { name: string; title: string; about: string; body: string }[];
  /** The change that makes the issue. */
  readonly create: (draft: IssueDraft) => Record<string, unknown>;
}

export interface IssueService {
  readonly name: 'GitHub' | 'GitLab';
  readonly list: (link: Link, ref: RepoRef, state: IssueState, after: Cursor) => Promise<IssueListing>;
  /** The issue and `pages` pages of its timeline. */
  readonly read: (link: Link, ref: RepoRef, number: number, pages: number) => Promise<IssueRead>;
  readonly edit: (link: Link, ref: RepoRef, params: Record<string, unknown>) => Promise<Changed>;
  /** `name` asks what to look for, when the forge has more than it gives at once. */
  readonly options: (link: Link, ref: RepoRef, kind: ChoiceKind, name?: () => Promise<string | null>) => Promise<Option[]>;
  readonly templates: (link: Link, ref: RepoRef) => Promise<IssueTemplates>;
}
