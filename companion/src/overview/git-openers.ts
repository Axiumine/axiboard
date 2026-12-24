// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';

import { carryRepoPatch } from '@/git/repo-choice';
import { parseGitView } from '@/projects/tabs';
import { useProjectUiStore } from '@/projects/ui-store';
import { request } from '@/store/connection';
import type { Action } from '@axiboard/shared/overview/types';
import type { SideDiff } from '@axiboard/shared/remote/dto-git';
import { hgProjectId, type Vcs } from '@axiboard/shared/vcs-id';
import { Gone, showTab, type Handlers, type Run } from './action-run';

// The actions of the widgets that open something of a repository, of Git's or of Mercurial's: a commit, what is not
// committed, the list of the worktrees to remove.

type Of<O extends Action['op']> = Extract<Action, { op: O }>;

/** By this id the views know the project: those of the Mercurial tab are the Git tab's, on a project of its own. */
const idIn = (vcs: Vcs, { page: { project } }: Run): string => (vcs === 'hg' ? hgProjectId(project.id) : project.id);

/** A view of the tab, on one repository when it is named. */
export function showRepositories(run: Run, { vcs, view, repoPath }: { vcs: Vcs; view: string; repoPath: string | undefined }): void {
  const id = idIn(vcs, run);
  showTab(run, vcs, () => {
    const { get, patch } = useProjectUiStore.getState();
    patch(id, { gitView: parseGitView(view) ?? 'history', ...(repoPath && carryRepoPatch(get(id), repoPath)) });
  });
}

const NOT_CHANGED = 'File is not currently changed';

/** A file opens its changes; without one, all that is not committed in the repository. */
async function openChanges({ vcs, repoPath, file }: Of<'open-changes'>, run: Run): Promise<void> {
  if (repoPath === undefined) {
    showRepositories(run, { vcs, view: 'history', repoPath });
    return;
  }
  const place = { projectId: idIn(vcs, run), folder: repoPath };
  if (!file) {
    router.push({ pathname: '/git', params: place });
    return;
  }
  const { path, oldPath, code, kind } = file;
  const side = file.side === 'staged' ? 'staged' : 'unstaged';
  const answer = await request<SideDiff | { error: string }>('get-project-git-diff', [place.projectId, repoPath, path, side]);
  if (!run.page.isInView()) return;
  if ('error' in answer && answer.error === NOT_CHANGED && !path.endsWith('/')) throw new Gone('This file has no changes any more.');
  router.push({ pathname: '/diff', params: { ...place, path, side, code, status: kind, ...(oldPath && { oldPath }) } });
}

export const GIT_OPENERS = {
  'open-commit': ({ vcs, repoPath, hash }, run) => { router.push({ pathname: '/graph', params: { projectId: idIn(vcs, run), folder: repoPath, commit: hash } }); },
  'open-changes': openChanges,
  'open-merged': ({ mainPath }, { page: { project } }) => { router.push({ pathname: '/worktrees/merged', params: { projectId: project.id, repo: mainPath } }); },
} satisfies Partial<Handlers>;
