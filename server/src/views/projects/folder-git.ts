// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Git says of a project's attached folders, for its header and its settings.
import type { Project, ProjectFolder } from '@axiboard/shared/remote/dto';
import type { FolderGit } from '@axiboard/shared/remote/dto-git';
import { useEvery } from '../../ui/every';
import { useLoaded } from '../../ui/hooks';

/** The engine keeps what it read of a folder this long. */
const GIT_MS = 30_000;

export function useFolderGit({ id, folders }: Pick<Project, 'id' | 'folders'>): Readonly<Partial<Record<string, FolderGit>>> {
  const paths = folders.map((folder) => folder.path).join('\n');
  const loaded = useLoaded(`project-git:${id}:${paths}`, async (link): Promise<Record<string, FolderGit>> => {
    if (!paths || !link.has('get-project-git-status')) return {};
    const { byPath = {} } = await link.request('get-project-git-status', id, {});
    return byPath;
  });
  useEvery(GIT_MS, loaded.reload);
  return loaded.data ?? {};
}

/** A worktree's branch is set when it is attached; a folder used in place is on what is checked out now. */
export function folderBranch(folder: ProjectFolder, git: FolderGit | undefined): string {
  if (folder.mode === 'worktree') return folder.branch ?? '';
  return git?.git ? (git.branch ?? '') : '';
}
