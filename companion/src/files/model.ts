// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's explorer, as the desktop's (public/project-files-view.js in
// axiboard): a tab for the project folder and one for each attached
// folder, each a tree of list-project-directory listings. The tree itself is
// in shared/, which Axiboard Server draws too.

import type { Project } from '@/projects/model';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { TimelineEntry, Timeline } from '@axiboard/shared/remote/dto-git';
import { folderParts } from '@axiboard/shared/files-tree';
export type { TimelineEntry, Timeline };
export type { FileEntry };
export { byteSize, filesRoots, folderParts, foldersToList, HIDDEN_NAMES, parentRelative, pasteTarget, remapExpanded, treeRows, type FilesRoot, type TreeRow } from '@axiboard/shared/files-tree';

export type FolderChip = { path: string; name: string; branch?: string; kind: 'folder' | 'worktree' };

/**
 * The project's attached folders, each as the desktop's header chip: its name
 * and its branch. The branch is the one git reports now (`repos`, the Git
 * tab's repositories) and falls back to the one the project stored.
 */
export function folderChips(project: Pick<Project, 'folders'>, repos?: readonly { path: string; branch?: string; error?: string }[]): FolderChip[] {
  const chips: FolderChip[] = [];
  for (const folder of project.folders || []) {
    if (!folder?.path || chips.some((chip) => chip.path === folder.path)) continue;
    const live = repos?.find((repo) => repo.path === folder.path && !repo.error)?.branch;
    chips.push({ path: folder.path, ...folderParts(folder.path, live || folder.branch), kind: folder.mode === 'worktree' ? 'worktree' : 'folder' });
  }
  return chips;
}

const withoutEnd = (path: string): string => path.replace(/(?<![\\/])[\\/]+$/, '');

/** The folder of the project that is this repository, for its graph; undefined when the repository is around one, or elsewhere. */
export function timelineFolder(project: Pick<Project, 'root' | 'folders'>, repoRoot: string | null | undefined): string | undefined {
  const folders: { path: string; realPath?: string }[] = [{ path: project.root }, ...(project.folders || [])];
  return repoRoot ? folders.find(({ path, realPath }) => [path, realPath].some((each) => each && withoutEnd(each) === withoutEnd(repoRoot)))?.path : undefined;
}

export { joinPath } from './computer-path';

/**
 * What to type into a chat for a file: an @-mention for Claude, the path for
 * Codex and OpenCode (OpenCode attaches a file only when it is picked from its
 * own @ popup; a typed @path stays text).
 */
export function chatMention(runtime: string | null | undefined, cwd: string | null | undefined, filePath: string): string {
  let ref = filePath;
  if (cwd && filePath.startsWith(cwd + '/')) ref = filePath.slice(cwd.length + 1);
  if (runtime === 'codex' || runtime === 'opencode') return (/\s/.test(ref) ? `'${ref.replace(/'/g, "'\\''")}'` : ref) + ' ';
  return (/\s/.test(ref) ? `@"${ref}"` : `@${ref}`) + ' ';
}

/** A draft with a mention added: on a new line after text that does not end in a space. */
export function appendMention(text: string, mention: string): string {
  if (!text) return mention;
  return /\s$/.test(text) ? text + mention : `${text} ${mention}`;
}
