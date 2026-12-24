// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useInfiniteQuery } from '@tanstack/react-query';

import { firstAge } from '@/git/chosen-remotes';
import { queryClient } from '@/remote/query';
import { useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import { GITHUB_QUERIES, type GithubIssueDetailAnswer, type GithubIssueEditAnswer, type GithubIssuesAnswer, type IssueState, type RepoRef } from './model';
import { projectNotices } from './notices';

// GitHub's issues, read by gh on the computer.
const READ_TIMEOUT_MS = 75_000;
// The computer gives gh two minutes for a change.
const ACTION_TIMEOUT_MS = 150_000;
const STALE_MS = 60_000;

export const { useNotice: useIssuesNotice, setNotice: setIssuesNotice } = projectNotices();

const key = (name: string, ref: RepoRef | null, ...rest: unknown[]) => ['github-issues', name, ref?.projectId, ref?.folder, ref?.remote ?? '', ...rest];
const opts = (ref: RepoRef, extra: Record<string, unknown>) => (ref.remote ? { remote: ref.remote, ...extra } : extra);

/** One page read, or an error thrown, so a list keeps the pages it has and says what went wrong. */
async function page<T extends { ok?: boolean; error?: string }>(method: 'get-issues' | 'get-issue', ref: RepoRef, extra: Record<string, unknown>, fallback: string): Promise<T> {
  const answer = await ask<T>(method, [ref.projectId, ref.folder, opts(ref, extra)], READ_TIMEOUT_MS);
  if (!answer.ok) throw new Error(answer.error || fallback);
  return answer;
}

/** The issues of a state, a page at a time, newest first. */
export function useGithubIssues(ref: RepoRef | null, state: IssueState, enabled: boolean) {
  const online = useConnection((s) => s.status.state === 'online');
  return useInfiniteQuery({
    queryKey: key('list', ref, state),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, queryKey }) => page<GithubIssuesAnswer>('get-issues', ref as RepoRef, { query: GITHUB_QUERIES[state], after: pageParam, ...firstAge(queryKey) }, 'The issues could not be read.'),
    getNextPageParam: (last) => (last.hasNextPage ? last.endCursor : undefined),
    enabled: enabled && online && !!ref,
    staleTime: STALE_MS,
  });
}

/** An issue with the first page of its timeline, and the pages after it as they are asked for. */
export function useGithubIssue(ref: RepoRef, number: number) {
  const online = useConnection((s) => s.status.state === 'online');
  return useInfiniteQuery({
    queryKey: key('issue', ref, number),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => page<GithubIssueDetailAnswer>('get-issue', ref, { number, after: pageParam }, 'The issue could not be read.'),
    getNextPageParam: (last) => (last.timeline?.hasNextPage ? last.timeline.endCursor : undefined),
    enabled: online && number > 0,
    staleTime: 10_000,
  });
}

/** Read the issues of a repository again: the list and the pages open. */
export function reloadGithubIssues(ref: Pick<RepoRef, 'projectId' | 'folder'>): Promise<unknown> {
  return queryClient.invalidateQueries({ queryKey: ['github-issues'], predicate: (q) => q.queryKey[2] === ref.projectId && q.queryKey[3] === ref.folder });
}

/** One change to an issue (edit-issue). Resolves { ok, message } or { error }; what it touched is read again. */
export async function editGithubIssue(ref: RepoRef, params: Record<string, unknown>): Promise<GithubIssueEditAnswer> {
  const answer = await ask<GithubIssueEditAnswer>('edit-issue', [ref.projectId, ref.folder, opts(ref, params)], ACTION_TIMEOUT_MS);
  reloadGithubIssues(ref).catch(() => {});
  return answer;
}
