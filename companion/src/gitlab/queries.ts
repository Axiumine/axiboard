// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { firstAge } from '@/git/chosen-remotes';
import { projectNotices } from '@/issues/notices';
import { queryClient } from '@/remote/query';
import { useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import type { GitlabIssueFilter } from '@axiboard/shared/gitlab-issue-filter';
import { listOptions, type Filters } from '@axiboard/shared/gitlab-mr-filter';
import {
  isActive,
  pollDelay,
  type GitlabRef,
  type IssueAnswer,
  type IssueEditAnswer,
  type IssuesAnswer,
  type JobAnswer,
  type JobLogAnswer,
  type MergeRequestAnswer,
  type MergeRequestEditAnswer,
  type MergeRequestsAnswer,
  type PipelineAnswer,
  type PipelineFilters,
  type PipelinesAnswer,
  type PipelinesEditAnswer,
  type CiFileAnswer,
  type PipelinesManageAnswer,
  type PipelinesSection,
  type RunFormAnswer,
  type StatusAnswer,
} from './model';

// GitLab through glab on the computer: a merge request page, a pipeline with its jobs are a few requests.
const READ_TIMEOUT_MS = 75_000;
// The computer gives glab two minutes for a change.
const ACTION_TIMEOUT_MS = 150_000;
const STALE_MS = 60_000;

function opts(ref: GitlabRef, extra: Record<string, unknown> = {}) {
  return ref.remote ? { remote: ref.remote, ...extra } : { ...extra };
}

/** The key every query of one repository starts with, so a change can read them all again. */
function key(name: string, ref: GitlabRef, ...rest: unknown[]) {
  return ['gitlab', name, ref.projectId, ref.folder, ref.remote ?? '', ...rest];
}

function useOnline() {
  return useConnection((s) => s.status.state === 'online');
}

/** Is glab there, which project is this folder, is it signed in (the tab's empty states). */
export function useGitlabStatus(ref: GitlabRef | null, enabled = true) {
  const online = useOnline();
  return useQuery({
    queryKey: ref ? key('status', ref) : ['gitlab', 'status', 'none'],
    queryFn: () => ask<StatusAnswer & { ok?: boolean }>('get-gitlab-status', [ref?.projectId, ref?.folder, opts(ref as GitlabRef)], READ_TIMEOUT_MS),
    enabled: enabled && online && !!ref,
    staleTime: STALE_MS,
  });
}

/** Turns a failed page into a thrown error, so a list keeps the pages it has and shows what went wrong. */
function okOrThrow<T extends { ok?: boolean; error?: string }>(answer: T, fallback: string): T {
  if (!answer.ok) throw new Error(answer.error || fallback);
  return answer;
}

/** The merge requests the filters leave, a page at a time; the next page is the one GitLab says. */
export function useMergeRequests(ref: GitlabRef | null, filters: Filters, enabled = true) {
  const online = useOnline();
  return useInfiniteQuery({
    queryKey: ref ? key('mrs', ref, filters) : ['gitlab', 'mrs', 'none'],
    initialPageParam: 1,
    queryFn: async ({ pageParam, queryKey }) => okOrThrow(await ask<MergeRequestsAnswer>('get-gitlab-merge-requests', [ref?.projectId, ref?.folder, opts(ref as GitlabRef, { ...listOptions(filters, pageParam), ...firstAge(queryKey) })], READ_TIMEOUT_MS), 'The merge requests could not be read.'),
    getNextPageParam: (last) => ('nextPage' in last ? (last.nextPage ?? undefined) : undefined),
    enabled: enabled && online && !!ref,
    staleTime: STALE_MS,
  });
}

/** One part of a merge request's page: the overview opens it; the others are read when their tab is shown. */
export function useMergeRequestPart(ref: GitlabRef, iid: number, part: 'overview' | 'commits' | 'changes' | 'pipelines', enabled = true) {
  const online = useOnline();
  return useQuery({
    queryKey: key('mr', ref, iid, part),
    queryFn: () => ask<MergeRequestAnswer>('get-gitlab-merge-request', [ref.projectId, ref.folder, opts(ref, { iid, part })], READ_TIMEOUT_MS),
    enabled: enabled && online && iid > 0,
    staleTime: 10_000,
  });
}

/** The issues a filter leaves, a page at a time. */
export function useIssues(ref: GitlabRef | null, filter: GitlabIssueFilter, enabled = true) {
  const online = useOnline();
  return useInfiniteQuery({
    queryKey: ref ? key('issues', ref, filter) : ['gitlab', 'issues', 'none'],
    initialPageParam: 1,
    queryFn: async ({ pageParam, queryKey }) => okOrThrow(await ask<IssuesAnswer>('get-gitlab-issues', [ref?.projectId, ref?.folder, opts(ref as GitlabRef, { filter, page: pageParam, ...firstAge(queryKey) })], READ_TIMEOUT_MS), 'The issues could not be read.'),
    getNextPageParam: (last) => ('nextPage' in last ? (last.nextPage ?? undefined) : undefined),
    enabled: enabled && online && !!ref,
    staleTime: STALE_MS,
  });
}

/** An issue (with the first page of its notes), and the pages after it as they are asked for. */
export function useIssue(ref: GitlabRef, number: number) {
  const online = useOnline();
  return useInfiniteQuery({
    queryKey: key('issue', ref, number),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => okOrThrow(await ask<IssueAnswer>('get-gitlab-issue', [ref.projectId, ref.folder, opts(ref, { number, page: pageParam })], READ_TIMEOUT_MS), 'The issue could not be read.'),
    getNextPageParam: (last) => ('timeline' in last ? (last.timeline.nextPage ?? undefined) : undefined),
    enabled: online && number > 0,
    staleTime: 10_000,
  });
}

/** The pipelines the filters leave, newest first, a page at a time; read again every 15 s while one is going. */
export function usePipelines(ref: GitlabRef | null, filters: PipelineFilters, enabled = true) {
  const online = useOnline();
  const chosen = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  return useInfiniteQuery({
    queryKey: ref ? key('pipelines', ref, filters) : ['gitlab', 'pipelines', 'none'],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => okOrThrow(await ask<PipelinesAnswer>('get-gitlab-pipelines', [ref?.projectId, ref?.folder, opts(ref as GitlabRef, { page: pageParam, ...chosen })], READ_TIMEOUT_MS), 'The pipelines could not be read.'),
    getNextPageParam: (last) => ('nextPage' in last ? (last.nextPage ?? undefined) : undefined),
    enabled: enabled && online && !!ref,
    staleTime: 20_000,
    refetchInterval: (q) => {
      const pages = q.state.data?.pages ?? [];
      const going = pages.some((page) => 'items' in page && page.items.some((item) => isActive(item.status)));
      return going ? 15_000 : false;
    },
  });
}

/** One pipeline with its stages and jobs; read again every 5 s while it goes. */
export function usePipeline(ref: GitlabRef, id: number) {
  const online = useOnline();
  return useQuery({
    queryKey: key('pipeline', ref, id),
    queryFn: () => ask<PipelineAnswer>('get-gitlab-pipeline', [ref.projectId, ref.folder, opts(ref, { pipelineId: id })], READ_TIMEOUT_MS),
    enabled: online && id > 0,
    staleTime: 10_000,
    refetchInterval: (q) => {
      const data = q.state.data;
      return pollDelay(!!(data && 'pipeline' in data && isActive(data.pipeline.status)), !!data && !('pipeline' in data));
    },
  });
}

/** One job; read again every 5 s while it goes. */
export function useJob(ref: GitlabRef, id: number) {
  const online = useOnline();
  return useQuery({
    queryKey: key('job', ref, id),
    queryFn: () => ask<JobAnswer>('get-gitlab-job', [ref.projectId, ref.folder, opts(ref, { jobId: id })], READ_TIMEOUT_MS),
    enabled: online && id > 0,
    staleTime: 10_000,
    refetchInterval: (q) => {
      const data = q.state.data;
      return pollDelay(!!(data && 'job' in data && isActive(data.job.status)), !!data && !('job' in data));
    },
  });
}

/** A job's log (the last 2 MB); read again every 5 s while the job goes (`going`), once more when it ends. */
export function useJobLog(ref: GitlabRef, id: number, going: boolean) {
  const online = useOnline();
  return useQuery({
    queryKey: key('job-log', ref, id),
    queryFn: () => ask<JobLogAnswer>('get-gitlab-job-log', [ref.projectId, ref.folder, opts(ref, { jobId: id })], READ_TIMEOUT_MS),
    enabled: online && id > 0,
    staleTime: going ? 0 : 60_000,
    refetchInterval: going ? 5_000 : false,
  });
}

/** The branches and tags that match `query`, and the variables the CI file declares at `at` (the default branch without it). */
export function useRunForm(ref: GitlabRef, at: string | undefined, query: string) {
  const online = useOnline();
  return useQuery({
    queryKey: key('run-form', ref, at ?? '', query),
    queryFn: () => ask<RunFormAnswer>('get-gitlab-run-form', [ref.projectId, ref.folder, opts(ref, { ref: at, query })], READ_TIMEOUT_MS),
    enabled: online,
    staleTime: STALE_MS,
  });
}

/** One Manage list of the Pipelines view, a page at a time; `filter` is the state of the environments, or the environment of the deployments. */
export function useManageList<S extends PipelinesSection>(ref: GitlabRef, section: S, filter: { state?: string; environment?: string } = {}) {
  const online = useOnline();
  return useInfiniteQuery({
    queryKey: key(section, ref, filter.state ?? '', filter.environment ?? ''),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => okOrThrow(await ask<PipelinesManageAnswer<S>>('get-gitlab-pipelines-manage', [ref.projectId, ref.folder, { ...opts(ref), ...filter, section, page: pageParam }], READ_TIMEOUT_MS), 'The list could not be read.'),
    getNextPageParam: (last) => ('nextPage' in last ? (last.nextPage ?? undefined) : undefined),
    enabled: online,
    staleTime: STALE_MS,
  });
}

export const useSchedules = (ref: GitlabRef) => useManageList(ref, 'schedules');

/** The CI file at `at` (the default branch without it), with GitLab's check of it. */
export function useCiFile(ref: GitlabRef, at: string | undefined) {
  const online = useOnline();
  return useQuery({
    queryKey: key('ci-file', ref, at ?? ''),
    queryFn: () => ask<CiFileAnswer>('get-gitlab-ci-file', [ref.projectId, ref.folder, opts(ref, { ref: at })], READ_TIMEOUT_MS),
    enabled: online,
    staleTime: STALE_MS,
  });
}

/** Read everything of a repository's GitLab view again. */
export function reloadGitlab(ref: Pick<GitlabRef, 'projectId' | 'folder'>): Promise<unknown> {
  return queryClient.invalidateQueries({ queryKey: ['gitlab'], predicate: (q) => q.queryKey[2] === ref.projectId && q.queryKey[3] === ref.folder && q.queryKey[1] !== 'status' });
}

const AFTER_CHANGE_MS = [2500, 8000];

/** What a change touched is read again: at once, and twice more over the next seconds, when GitLab's pipelines and merge status catch up. */
function reloadAfterChange(ref: GitlabRef) {
  reloadGitlab(ref).catch(() => {});
  for (const ms of AFTER_CHANGE_MS)
    setTimeout(() => {
      reloadGitlab(ref).catch(() => {});
    }, ms);
}

/** One change to a merge request (edit-gitlab-merge-request). Resolves { ok, message } or { error }. */
export async function editMergeRequest(ref: GitlabRef, params: Record<string, unknown>): Promise<MergeRequestEditAnswer> {
  const answer = await ask<MergeRequestEditAnswer>('edit-gitlab-merge-request', [ref.projectId, ref.folder, opts(ref, params)], ACTION_TIMEOUT_MS);
  reloadAfterChange(ref);
  return answer;
}

/** One change to an issue (edit-gitlab-issue). */
export async function editIssue(ref: GitlabRef, params: Record<string, unknown>): Promise<IssueEditAnswer> {
  const answer = await ask<IssueEditAnswer>('edit-gitlab-issue', [ref.projectId, ref.folder, opts(ref, params)], ACTION_TIMEOUT_MS);
  reloadAfterChange(ref);
  return answer;
}

/** One change to the pipelines (edit-gitlab-pipelines): retry, cancel, play a job. */
export async function editPipelines(ref: GitlabRef, params: Record<string, unknown>): Promise<PipelinesEditAnswer> {
  const answer = await ask<PipelinesEditAnswer>('edit-gitlab-pipelines', [ref.projectId, ref.folder, opts(ref, params)], ACTION_TIMEOUT_MS);
  reloadAfterChange(ref);
  return answer;
}

// --- What happened: the line over the list ---

export const { useNotices: useGitlabNotices, useNotice: useGitlabNotice, setNotice: setGitlabNotice } = projectNotices();
