// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useMemo } from 'react';

import { useGitlabStatus } from '@/gitlab/queries';
import type { GitlabRef } from '@/gitlab/model';
import { useGitInfo } from '@/git/info-query';
import { historyRepos, type RepoRef } from '@/git/repo-choice';
import type { Project } from '@/projects/model';
import { useProjectUi } from '@/projects/ui-store';
import { useCapability } from '@/store/connection';
import { useRepoSelection } from '../project/useRepoSelection';

/**
 * The repository the GitLab view reads, as the Git tab's other views choose it (one selection for all): its folder, the
 * GitLab remote chosen there when there are several, and what glab says of it (the status, kept for the tab's empty states
 * and for whether the Git tab offers GitLab at all).
 */
export function useGitlabRepo(project: Project, enabled = true) {
  const pid = project.id;
  const supported = useCapability('get-gitlab-status');
  const [remotes, patchUi] = useProjectUi(pid, (ui) => ui.gitlabRemotes);
  // The repositories are read by History too: use what is cached. Until they arrive, the project's folders stand in.
  const info = useGitInfo(pid, false);
  const known = info.data?.repositories;
  const repositories = useMemo(
    () => historyRepos(known ?? project.folders.map((folder): RepoRef => ({ path: folder.path }))),
    [known, project.folders],
  );
  const { selection, only } = useRepoSelection(pid, repositories);
  const folder = selection.primary;
  const remote = folder ? remotes?.[folder] : undefined;
  const ref = useMemo<GitlabRef | null>(() => (supported && folder ? { projectId: pid, folder, remote } : null), [supported, folder, pid, remote]);
  const status = useGitlabStatus(ref, enabled);
  const setRemote = useCallback((name: string) => {
    if (folder) patchUi({ gitlabRemotes: { ...remotes, [folder]: name } });
  }, [folder, remotes, patchUi]);
  return { supported, repositories, selection, only, ref, status, setRemote };
}

export type GitlabRepo = ReturnType<typeof useGitlabRepo>;
