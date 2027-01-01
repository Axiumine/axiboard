// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request being written: what it holds, kept while the program runs until it is made, and what GitLab is asked.
import { titleFromBranch } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Link } from '../../link/link';
import type { Choice } from '../../ui/contract';

export interface NewMr {
  readonly source: string;
  readonly target: string;
  readonly title: string;
  readonly description: string;
  readonly draft: boolean;
  readonly squash: boolean;
  readonly removeSourceBranch: boolean;
  /** People by their id, named. */
  readonly assignees: readonly Choice[];
  readonly reviewers: readonly Choice[];
  readonly labels: readonly string[];
  readonly milestone: Choice | null;
}

const EMPTY: NewMr = { source: '', target: '', title: '', description: '', draft: false, squash: false, removeSourceBranch: false, assignees: [], reviewers: [], labels: [], milestone: null };

const KEPT = new WeakMap<Link, Map<string, NewMr>>();

const keyOf = ({ projectId, folder }: RepoRef): string => [projectId, folder].join('\n');

export const keptNewMr = (link: Link, ref: RepoRef): NewMr => KEPT.get(link)?.get(keyOf(ref)) ?? EMPTY;

export function keepNewMr(link: Link, ref: RepoRef, draft: NewMr): void {
  const mine = KEPT.get(link) ?? new Map<string, NewMr>();
  KEPT.set(link, mine);
  mine.set(keyOf(ref), draft);
}

export const dropNewMr = (link: Link, ref: RepoRef): void => keepNewMr(link, ref, EMPTY);

/** The branches a new merge request starts from, as a branch's menu names them. */
export interface NewFrom {
  readonly source: string;
  readonly target?: string | undefined;
}

/** The kept draft as one of that branch: what was written for it stays, and another branch's title goes. */
export function draftFrom(kept: NewMr, from: NewFrom | undefined): NewMr {
  if (!from) return kept;
  const isOwn = !kept.source || kept.source === from.source;
  const title = isOwn && kept.title.trim() ? kept.title : titleFromBranch(from.source);
  return { ...kept, source: from.source, title, ...(from.target ? { target: from.target } : {}) };
}

/** What edit-gitlab-merge-request is asked, as the desktop's page asks it. */
export function createParams({ source, target, title, description, draft, squash, removeSourceBranch, labels, assignees, reviewers, milestone }: NewMr): Record<string, unknown> {
  const ids = (people: readonly Choice[]): number[] => people.map((person) => Number(person.id));
  return {
    kind: 'create',
    sourceBranch: source,
    targetBranch: target,
    title,
    description,
    draft,
    squash,
    removeSourceBranch,
    labels,
    assigneeIds: ids(assignees),
    reviewerIds: ids(reviewers),
    ...(milestone ? { milestoneId: Number(milestone.id) } : {}),
  };
}
