// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pull request views read and send: the list, the pages of closed and merged ones, and the changes.
import { useRef } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { PAGE_SIZE } from '@axiboard/shared/pulls-list-model';
import type { EditParams, OpenListing, PageListing, PageState, PullRequest, PullRequestAction, MergeMethod, ActionAnswer } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';
import type { Changed } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { answered, type Succeeded } from '../forges/text';

const UNREADABLE = 'The pull requests could not be read';

/** Every open pull request of a repository, drafts too, with what may be done there. */
export function useOpenPulls(ref: RepoRef): Loaded<OpenListing> {
  return useLoaded(`pulls ${ref.folder} ${ref.remote ?? ''}`, async (link) => answered(await link.request('get-pull-requests', ref.projectId, ref.folder, withRemote(ref, {})), UNREADABLE), ['chosen-remote-changed']);
}

export interface Paged {
  readonly items: PullRequest[];
  readonly hasMore: boolean;
}

export interface PagedPulls extends Loaded<Paged> {
  readonly more: () => void;
}

/** `count` pages of the closed or merged ones, following each page's cursor. */
async function readPages(link: Link, ref: RepoRef, states: PageState[], count: number): Promise<Paged> {
  const items: PullRequest[] = [];
  let after: string | null = null;
  let hasMore = states.length > 0;
  for (let page = 0; page < count && hasMore; page += 1) {
    const answer: Succeeded<PageListing> = answered(await link.request('get-pull-requests-page', ref.projectId, ref.folder, withRemote(ref, { states, first: PAGE_SIZE, ...(after ? { after } : {}) })), UNREADABLE);
    items.push(...(answer.items ?? []));
    after = answer.endCursor ?? null;
    hasMore = !!answer.hasNextPage && after !== null;
  }
  return { items, hasMore };
}

/** The closed and merged pull requests the filter asks for, a page at a time. */
export function usePagedPulls(ref: RepoRef, states: PageState[]): PagedPulls {
  const count = useRef(1);
  const loaded = useLoaded(`pages ${ref.folder} ${ref.remote ?? ''} ${states.join()}`, (link) => readPages(link, ref, states, count.current), ['chosen-remote-changed']);
  const more = (): void => {
    count.current += 1;
    loaded.reload();
  };
  return { ...loaded, more };
}

export interface ActionParams {
  readonly number: number;
  readonly action: PullRequestAction;
  readonly method?: MergeMethod;
  readonly deleteBranch?: boolean;
  readonly headOid?: string;
}

export const runPullAction = (link: Link, ref: RepoRef, params: ActionParams): Promise<ActionAnswer> => link.request('run-pull-request-action', ref.projectId, ref.folder, withRemote(ref, { ...params }));

export const editPull = (link: Link, ref: RepoRef, params: EditParams): Promise<Changed> => link.request('edit-pull-request', ref.projectId, ref.folder, withRemote(ref, { ...params }));
