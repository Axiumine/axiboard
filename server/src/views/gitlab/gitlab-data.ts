// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitLab's views share: the context of a change, the changes themselves and the reads by state.
import { errorTitle } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PipelinesEditAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import { useChange, type Change } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { useRepoDialogs } from '../forges/repo-name';

export interface GitlabContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly copy: (text: string) => boolean;
  readonly change: Change;
  readonly ref: RepoRef;
}

export function useGitlabContext(ref: RepoRef, after: () => void): GitlabContext {
  const { link } = useShell();
  const dialogs = useRepoDialogs()(ref.folder);
  const copy = useCopy();
  return { link, dialogs, copy, change: useChange(after), ref };
}

/** An answer of GitLab, or an error under the words of its code: a read that failed says `error` with no `ok`. */
export function gitlabAnswer<T extends { ok?: boolean; error?: string; code?: string }>(answer: T): Exclude<T, { ok?: false }> {
  if (!succeeded(answer)) throw new Error(`${errorTitle(answer.code)}: ${answer.error ?? 'GitLab did not answer'}`);
  return answer;
}

const succeeded = <T extends { ok?: boolean; error?: string }>(answer: T): answer is Exclude<T, { ok?: false }> => answer.ok !== false && !answer.error;

export const editMr = ({ change, link, ref }: GitlabContext, params: Record<string, unknown>): Promise<boolean> => change.send(() => link.request('edit-gitlab-merge-request', ref.projectId, ref.folder, withRemote(ref, params)), 'Done.', 'GitLab did not do it.');

type Made = Extract<PipelinesEditAnswer, { ok: true }>;

/** A change of pipelines, jobs or schedules: what GitLab answered (the new pipeline or job, for one), null when it was not done. */
export async function editPipelinesFor({ change, link, ref }: GitlabContext, params: Record<string, unknown>): Promise<Made | null> {
  const got: { answer?: PipelinesEditAnswer } = {};
  const send = async (): Promise<PipelinesEditAnswer> => {
    got.answer = await link.request('edit-gitlab-pipelines', ref.projectId, ref.folder, withRemote(ref, params));
    return got.answer;
  };
  const done = await change.send(send, 'Done.', 'GitLab did not do it.');
  return done && got.answer?.ok ? got.answer : null;
}

export const editPipelines = async (context: GitlabContext, params: Record<string, unknown>): Promise<boolean> => (await editPipelinesFor(context, params)) !== null;
