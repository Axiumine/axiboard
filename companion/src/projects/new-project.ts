// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { request, useCapability } from '@/store/connection';
import type { FolderGitAnswer, FolderRepositories, WorktreeEnvFiles } from '@axiboard/shared/remote/dto-git';

/** One folder of New project. `mode` is null until it is known: a plain folder is used in place on its own, a repository asks. */
export interface NewFolder {
  path: string;
  mode: 'in-place' | 'worktree' | null;
  branch: string;
  /** null while the computer is asked; a computer older than the question says nothing. */
  git: FolderGitAnswer | null;
  envFiles: string[];
  copyEnv: string[];
  /** The note of the search for the repositories inside it. */
  note: string;
}

const newFolder = (path: string, git: FolderGitAnswer | null, mode: NewFolder['mode']): NewFolder => ({ path, mode, branch: '', git, envFiles: [], copyEnv: [], note: '' });

/** What Create sends for the folders. */
export function folderSpecs(folders: NewFolder[], sharedBranch: boolean) {
  return folders.map((f) => ({
    path: f.path,
    mode: f.mode || ('in-place' as const),
    branch: f.mode === 'worktree' && !sharedBranch ? f.branch.trim() : '',
    copyEnv: f.mode === 'worktree' ? f.copyEnv : [],
  }));
}

/**
 * The folders of New project: what the computer says of each as it is added
 * (Git, env files), and, for the first one, the repositories inside it, each
 * added as a folder of its own that can be taken out again.
 */
export function useNewFolders() {
  const [folders, setFolders] = useState<NewFolder[]>([]);
  const [scanning, setScanning] = useState(false);
  const canAsk = useCapability('get-folder-git-status');
  const canScan = useCapability('find-folder-repositories');
  const canReadEnv = useCapability('list-folder-env-files');

  const change = (path: string, patch: Partial<NewFolder>) => setFolders((all) => all.map((f) => (f.path === path ? { ...f, ...patch } : f)));

  const read = async (path: string) => {
    if (!canAsk) return;
    const [git, env] = await Promise.all([request<FolderGitAnswer>('get-folder-git-status', [path]).catch(() => ({ git: false })), canReadEnv ? request<WorktreeEnvFiles>('list-folder-env-files', [path]).catch(() => null) : null]);
    setFolders((all) =>
      all.map((f) =>
        f.path !== path
          ? f
          : {
              ...f,
              git,
              envFiles: env?.files || [],
              copyEnv: env?.defaults || [],
              mode: f.mode ?? (git?.git ? null : 'in-place'),
            },
      ),
    );
  };

  const append = (paths: string[]) => {
    setFolders((all) => [...all, ...paths.filter((p) => !all.some((f) => f.path === p)).map((p) => newFolder(p, null, canAsk ? null : 'in-place'))]);
    for (const path of paths) read(path).catch(() => {});
  };

  const findInside = async (path: string) => {
    if (!canScan) return;
    setScanning(true);
    const result = await request<FolderRepositories>('find-folder-repositories', [path], { timeoutMs: 30_000 }).catch(() => null);
    setScanning(false);
    const repos = result?.repos;
    if (!repos) change(path, { note: 'Could not look for repositories inside this folder.' });
    else {
      if (result.limited) change(path, { note: 'The search stopped early: some repositories may be missing.' });
      else if (repos.length) change(path, { note: `${repos.length} repositor${repos.length === 1 ? 'y' : 'ies'} inside, added below.` });
      append(repos.map((repo) => repo.path));
    }
  };

  const add = (paths: string[]) => {
    if (!paths.length) return;
    const first = !folders.length;
    append(paths);
    if (first) findInside(paths[0]).catch(() => setScanning(false));
  };

  const remove = (path: string) => setFolders((all) => all.filter((f) => f.path !== path));

  return { folders, scanning, add, change, remove };
}
