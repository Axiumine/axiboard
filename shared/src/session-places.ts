// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a session is: its folder and its project, as the lists of the desktop name them. The phone app and Axiboard
// Server read it.

import type { Session } from './remote/dto';

/** What a list reads of a project: its folder holds the sessions that were not filed anywhere else. */
type PlaceProject = { id: string; name: string; root: string };

type Folded = { key: string; label: string };

const WORKTREE_PATH = /^(.+?)\/\.claude\/worktrees\/([^/]+)\/?$/;

function isPathInside(child: string, root: string): boolean {
  if (!child || !root) return false;
  if (child === root) return true;
  return child.startsWith(`${root}/`) || child.startsWith(`${root}\\`);
}

/** "<project name> · <relative path>" for a folder under a project's root, else null. */
function projectRootLabel(path: string, projects: readonly PlaceProject[]): string | null {
  for (const project of projects) {
    if (!isPathInside(path, project.root)) continue;
    return path === project.root ? project.name : `${project.name} · ${path.slice(project.root.length + 1)}`;
  }
  return null;
}

const partsOf = (path: string): string[] => path.split(/[\\/]/).filter(Boolean);

/** A folder's name: a Claude worktree reads "<repo folder>/<name>", a folder in a project as that project, any other by its last two parts. */
function folderLabel(path: string, projects: readonly PlaceProject[]): string {
  if (!path) return 'No folder';
  const [, repository, name] = WORKTREE_PATH.exec(path) ?? [];
  if (repository && name) return `${partsOf(repository).pop() || repository}/${name}`;
  return projectRootLabel(path, projects) || partsOf(path).slice(-2).join('/') || path;
}

/** A session's folder for grouping and filtering: a worktree is one of its own, "folder · worktree name". */
function folderOf(session: Pick<Session, 'projectPath'>, projects: readonly PlaceProject[]): Folded {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one short repetition up to fixed words, then one folder's name: its time grows with the length alone
  const path = session.projectPath || '';
  const [, repository, name] = WORKTREE_PATH.exec(path) ?? [];
  if (repository && name) return { key: path, label: `${folderLabel(repository, projects)} · worktree ${name}` };
  return { key: path, label: folderLabel(path, projects) };
}

/** Whether a path is that of a Claude worktree. */
function isWorktreePath(path: string): boolean {
  return WORKTREE_PATH.test(path);
}

/** The project a session belongs to: the one it was filed in, else the one whose folder holds it. */
function projectOf(session: Pick<Session, 'projectId' | 'projectPath'>, projects: readonly PlaceProject[]): { id: string; name: string } | null {
  const filed = session.projectId ? projects.find((p) => p.id === session.projectId) : undefined;
  const found = filed || projects.find((p) => isPathInside(session.projectPath, p.root));
  return found ? { id: found.id, name: found.name } : null;
}

export { isPathInside, folderLabel, folderOf, isWorktreePath, projectOf };
export type { PlaceProject };
