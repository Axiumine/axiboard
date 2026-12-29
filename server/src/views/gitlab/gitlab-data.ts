// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitLab's views share: the context of a change, the changes themselves and the reads by state.
import { errorTitle } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import { useChange, type Change } from '../forges/hooks';
import { withRemote } from '../forges/repo';

export interface GitlabContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly copy: (text: string) => boolean;
  readonly change: Change;
  readonly ref: RepoRef;
}

export function useGitlabContext(ref: RepoRef, after: () => void): GitlabContext {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  return { link, dialogs, copy, change: useChange(after), ref };
}

/** An answer of GitLab, or an error under the words of its code. */
export function gitlabAnswer<T extends { ok?: boolean; error?: string; code?: string }>(answer: T): Exclude<T, { ok?: false }> {
  if (!succeeded(answer)) throw new Error(`${errorTitle(answer.code)}: ${answer.error ?? 'GitLab did not answer'}`);
  return answer;
}

const succeeded = <T extends { ok?: boolean }>(answer: T): answer is Exclude<T, { ok?: false }> => answer.ok !== false;

export const editMr = ({ change, link, ref }: GitlabContext, params: Record<string, unknown>): Promise<boolean> => change.send(() => link.request('edit-gitlab-merge-request', ref.projectId, ref.folder, withRemote(ref, params)), 'Done.', 'GitLab did not do it.');

export const editPipelines = ({ change, link, ref }: GitlabContext, params: Record<string, unknown>): Promise<boolean> => change.send(() => link.request('edit-gitlab-pipelines', ref.projectId, ref.folder, withRemote(ref, params)), 'Done.', 'GitLab did not do it.');
