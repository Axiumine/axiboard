// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which services a project's repositories are on (get-project-forges, src/main/repo-forges.ts): the Git tab shows the
// views each one has.
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import type { StatusAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { ForgesAnswer, RepoForges } from '@axiboard/shared/remote/dto-issues';

// A server whose name does not say what it is: the computer asks glab, which asks every server it is signed in to.
const READ_TIMEOUT_MS = 75_000;
const STALE_MS = 30_000;
/** While glab has not said which of the other hosts are GitLab servers, they are read again after this. */
const ASK_AGAIN_MS = 2000;

const NO_REPOSITORY: RepoForges = { path: '', github: false, gitlab: false, otherHosts: [] };

/** The services of a repository; the project's first one's for a path the computer did not list (a repository inside a folder), null while they are not known. */
export function forgesOf(answer: ForgesAnswer | undefined, path: string | null | undefined): RepoForges | null {
  const list = answer?.repositories;
  if (!list) return null;
  const found = list.find((repo) => repo.path === path) ?? list[0] ?? NO_REPOSITORY;
  return answer.isAsking && !found.github && !found.gitlab && found.otherHosts.length ? null : found;
}

/** A repository on neither service by the names of its hosts, one of which may be a GitLab server of one's own: only glab can say. */
export const mayBeGitlab = (found: RepoForges | null): boolean => !!found && !found.github && !found.gitlab && found.otherHosts.length > 0;

/** The computer's words for having no glab, when that is what keeps it from saying. */
export function missingGlab(status: StatusAnswer | undefined): string | null {
  return status && 'state' in status && status.state === 'glab-missing' ? status.error : null;
}

/** The services as a computer from before get-project-forges lets the app tell: GitHub's views always, GitLab's when the folder is on it. */
export function olderForges(path: string | null, onGitlab: boolean): RepoForges {
  return { path: path ?? '', github: true, gitlab: onGitlab, otherHosts: [] };
}

export function useProjectForges(projectId: string, enabled: boolean) {
  const supported = useCapability('get-project-forges');
  const online = useConnection((s) => s.status.state === 'online');
  const [reading, setReading] = useState(false);
  const { data } = useQuery({
    queryKey: ['project-forges', projectId],
    queryFn: () => ask<ForgesAnswer>('get-project-forges', [projectId], READ_TIMEOUT_MS),
    enabled: enabled && online && supported,
    staleTime: STALE_MS,
    refetchInterval: (query) => (query.state.data?.isAsking ? ASK_AGAIN_MS : false),
  });
  /** Read again, asking glab too: the user has just signed in to a server. */
  const readAgain = useCallback(async () => {
    setReading(true);
    const answer = await ask<ForgesAnswer>('get-project-forges', [projectId, { fresh: true }], READ_TIMEOUT_MS);
    if (answer.repositories) queryClient.setQueryData(['project-forges', projectId], answer);
    setReading(false);
  }, [projectId]);
  return { supported, data, reading, readAgain };
}
