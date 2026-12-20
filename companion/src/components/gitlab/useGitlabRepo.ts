// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useMemo } from 'react';

import type { GitlabRef } from '@/gitlab/model';
import { useGitlabStatus } from '@/gitlab/queries';
import type { Project } from '@/projects/model';
import { useProjectUi } from '@/projects/ui-store';
import { useCapability } from '@/store/connection';

/**
 * The repository the views of GitLab read: the folder the Git tab shows, the GitLab remote chosen there when there are
 * several, and what glab says of it (the status, kept for the views' empty states).
 */
export function useGitlabRepo(project: Project, folder: string | null, enabled = true) {
  const pid = project.id;
  const supported = useCapability('get-gitlab-status');
  const [remotes, patchUi] = useProjectUi(pid, (ui) => ui.gitlabRemotes);
  const remote = folder ? remotes?.[folder] : undefined;
  const ref = useMemo<GitlabRef | null>(() => (supported && folder ? { projectId: pid, folder, remote } : null), [supported, folder, pid, remote]);
  const status = useGitlabStatus(ref, enabled);
  const setRemote = useCallback((name: string) => {
    if (folder) patchUi({ gitlabRemotes: { ...remotes, [folder]: name } });
  }, [folder, remotes, patchUi]);
  return { supported, ref, status, setRemote };
}

export type GitlabRepo = ReturnType<typeof useGitlabRepo>;
