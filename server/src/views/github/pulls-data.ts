// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pull request views read and send: one repository's open ones (the lists are in pulls-read.ts) and the changes.
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { EditParams, OpenListing, PullRequestAction, MergeMethod, ActionAnswer } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';
import type { Changed } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';

const UNREADABLE = 'The pull requests could not be read';

/** Every open pull request of a repository, drafts too, with what may be done there. */
export function useOpenPulls(ref: RepoRef): Loaded<OpenListing> {
  return useLoaded(`pulls ${ref.folder} ${ref.remote ?? ''}`, async (link) => answered(await link.request('get-pull-requests', ref.projectId, ref.folder, withRemote(ref, {})), UNREADABLE), ['chosen-remote-changed']);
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
