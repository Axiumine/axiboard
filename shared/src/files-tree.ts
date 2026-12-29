// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's explorer as the phone app and Axiboard Server draw it: one root for the project folder and one
// for each attached folder, each a tree of list-project-directory listings.

import type { FileEntry } from './remote/dto-files';
import type { ProjectFolder } from './remote/dto';

type FilesRoot = {
  path: string;
  label: string;
  kind: 'project' | 'folder' | 'worktree';
  /** A folder's name, and its branch when that adds something: the chip reads "name · branch", the branch in bold. */
  name?: string;
  branch?: string;
};

/** Hidden from the tree, as a code editor's explorer hides them by default. */
const HIDDEN_NAMES: ReadonlySet<string> = new Set(['.git', '.svn', '.hg', 'CVS', '.DS_Store', 'Thumbs.db']);

function basename(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

/** A folder's name and its branch, the branch left out when it only repeats the name (a worktree made for it). */
function folderParts(path: string, branch?: string | null): { name: string; branch?: string } {
  const name = basename(path);
  return branch && branch !== name ? { name, branch } : { name };
}

/** A project as this needs it; an older computer may send no folders. */
type ProjectPlaces = { root: string; folders?: readonly (ProjectFolder | null | undefined)[] | null };

/** The project folder first, then every attached folder ("name · branch" for a worktree on one). */
function filesRoots(project: ProjectPlaces): FilesRoot[] {
  const roots: FilesRoot[] = [{ path: project.root, label: 'Project', kind: 'project' }];
  for (const folder of project.folders || []) {
    if (!folder?.path || roots.some((r) => r.path === folder.path)) continue;
    const { name, branch } = folderParts(folder.path, folder.branch);
    roots.push({
      path: folder.path,
      label: branch ? `${name} · ${branch}` : name,
      kind: folder.mode === 'worktree' ? 'worktree' : 'folder',
      name,
      ...(branch ? { branch } : {}),
    });
  }
  return roots;
}

type TreeRow = { entry: FileEntry; depth: number };

/**
 * The rows of a tree: each folder's entries (listings by folder, '' the
 * root), the entries of open folders under them. A folder not listed yet
 * shows nothing under it.
 */
function treeRows(listings: Record<string, FileEntry[] | undefined>, expanded: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (rel: string, depth: number): void => {
    for (const entry of listings[rel] || []) {
      if (HIDDEN_NAMES.has(entry.name)) continue;
      rows.push({ entry, depth });
      if (entry.type === 'directory' && expanded.has(entry.relativePath)) walk(entry.relativePath, depth + 1);
    }
  };
  walk('', 0);
  return rows;
}

/** The folders whose listings the tree needs: the root, and every open folder whose parents are open too. */
function foldersToList(expanded: ReadonlySet<string>): string[] {
  const open = [...expanded].filter((rel) => {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) if (!expanded.has(parts.slice(0, i).join('/'))) return false;
    return true;
  });
  return ['', ...open.sort((a, b) => a.localeCompare(b))];
}

/** "512 B", "34 KB", "2.5 MB". */
function byteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function parentRelative(rel: string): string {
  const index = rel.lastIndexOf('/');
  return index < 0 ? '' : rel.slice(0, index);
}

/** Where a paste goes: into a folder, next to a file, or into the root. */
function pasteTarget(entry: Pick<FileEntry, 'relativePath' | 'type'> | null): string {
  if (!entry) return '';
  return entry.type === 'directory' ? entry.relativePath : parentRelative(entry.relativePath);
}

/** An open folder renamed, moved or deleted: the open folders under their new names (or gone). */
function remapExpanded(expanded: string[], from: string, to: string | null): string[] {
  const out: string[] = [];
  for (const rel of expanded) {
    if (rel === from || rel.startsWith(`${from}/`)) {
      if (to !== null) out.push(to + rel.slice(from.length));
    } else {
      out.push(rel);
    }
  }
  return out;
}

export type { FilesRoot, TreeRow, ProjectPlaces };
export { HIDDEN_NAMES, folderParts, filesRoots, treeRows, foldersToList, byteSize, parentRelative, pasteTarget, remapExpanded };
