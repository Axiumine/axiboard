// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which of Git and Mercurial a project has (get-project-vcs, src/main/vcs-wiring.ts): its page offers the Git tab,
// the Mercurial tab, both or neither. The Mercurial tab draws the Git tab's views with the project's id scoped to
// Mercurial (shared/src/vcs-id.ts): the computer sends the calls that carry it to Mercurial.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { onDesktopEvent, request, useCapability, useConnection } from '@/store/connection';
import type { ProjectVcs } from '@axiboard/shared/remote/dto-git';
import { hgProjectId, splitVcsId, type Vcs } from '@axiboard/shared/vcs-id';

export type VcsTabs = { git: boolean; hg: boolean };

/** A computer that cannot tell (an older one), or that has not answered yet: Git, as before. */
const GIT_ONLY: VcsTabs = { git: true, hg: false };

export function vcsTabs(answer: ProjectVcs | undefined): VcsTabs {
  return answer?.ok ? { git: answer.git === true, hg: answer.hg === true } : GIT_ONLY;
}

/**
 * The screens of a project: read again each time a page shows it, and when its folders change on the computer. The
 * last answer stays while the computer is away.
 */
export function useProjectVcs(projectId: string | undefined): VcsTabs {
  const supported = useCapability('get-project-vcs');
  const online = useConnection((s) => s.status.state === 'online');
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['project-vcs', projectId],
    queryFn: () => request<ProjectVcs>('get-project-vcs', [projectId]),
    enabled: online && supported && !!projectId,
    refetchOnMount: 'always',
  });
  useEffect(
    () =>
      onDesktopEvent((event) => {
        if (event === 'projects-changed') queryClient.invalidateQueries({ queryKey: ['project-vcs', projectId] });
      }),
    [projectId, queryClient],
  );
  return vcsTabs(data);
}

/** Which of the two a screen reads, from the project id it was given. */
export const vcsOf = (projectId: string): Vcs => splitVcsId(projectId).vcs;

/** The project's own id, for what is not of Git or Mercurial: its folders, a new session, the project itself. */
export const plainProjectId = (projectId: string): string => splitVcsId(projectId).projectId;

/** The project as the Mercurial tab's views take it. */
export const mercurialProject = <P extends { id: string }>(project: P): P => ({ ...project, id: hgProjectId(project.id) });
