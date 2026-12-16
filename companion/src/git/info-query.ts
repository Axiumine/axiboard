// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { onDesktopEvent, request, useConnection } from '@/store/connection';

import type { GitInfo } from '@axiboard/shared/remote/dto-git';

/**
 * The branch, changes and latest commits of each of a project's repositories.
 * By default it is read again each time the screen appears (and
 * `useRefreshOnRepoChange` keeps a screen on it current); pass
 * `refetchOnMount: false` to reuse what is cached.
 */
export function useGitInfo(projectId: string | undefined, refetchOnMount: 'always' | false = 'always') {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: ['git-info', projectId],
    queryFn: () => request<GitInfo>('get-project-git-info', [projectId]),
    enabled: online && !!projectId,
    refetchOnMount,
  });
}

// A burst of changes (an agent writing many files) is read once.
const COALESCE_MS = 150;

/**
 * Read the project's git info again whenever one of these repositories changes
 * on the computer (an agent's edit, a commit from a terminal, staging from
 * here): `git-graph-repo-changed` names the folder. `folders` null is every
 * folder; an empty list, none.
 */
export function useRefreshOnRepoChange(projectId: string | undefined, folders: readonly string[] | null): void {
  const queryClient = useQueryClient();
  const key = folders ? folders.join('\n') : null;
  useEffect(() => {
    if (!projectId) return undefined;
    const watched = key === null ? null : key ? key.split('\n') : [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onDesktopEvent((event, args) => {
      if (event !== 'git-graph-repo-changed') return;
      if (watched && !watched.includes(args[0])) return;
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        queryClient.invalidateQueries({ queryKey: ['git-info', projectId] });
      }, COALESCE_MS);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [projectId, key, queryClient]);
}
