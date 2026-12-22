// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Folder git state and the folder chips of the project's header (legacy projects-view.js, "Folder
// git state"). A worktree's branch is fixed when it is attached; an in-place folder is on whatever
// is checked out right now, so that is read live and cached briefly.
//
// A chip's label is a React root of its own (mountIsland on the `.ws-chip-label` span the header
// leaves empty): applyGitStatus draws it again when git answers, without touching the rest of the
// page, so a refresh never disturbs a field being edited.
import type { ReactElement, ReactNode } from 'react';
import { mountIsland } from '../../app/mount';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { pathBasename } from '../projects/helpers';
import { htmlElements } from './html-elements';
import { call, maybe } from './shell-page';
import { own } from './shell-calls';
import { projectViewerEl, ui } from './shell-state';
import type { ShellFolder, ShellProject } from './shell-state';
import { present } from '../../../common/present';

export const GIT_STATUS_TTL_MS = 30000;

/** What get-project-git-status answers for one folder. */
interface FolderGitState {
  git?: boolean;
  branch?: string;
  dirty?: boolean;
}

/** The path of the folder whose row or chip holds `element`. */
const rowPath = (element: Element): string | undefined => present(element.closest<HTMLElement>('[data-path]'), 'folder row').dataset.path;

export function folderGit(project: ShellProject, folder: ShellFolder): FolderGitState | null {
  return ui().git.get(project.id)?.byPath?.[folder.path] || null;
}

export function folderBranch(project: ShellProject, folder: ShellFolder): string {
  if (folder.mode === 'worktree') return folder.branch || '';
  const g = folderGit(project, folder);
  return g?.git ? g.branch || '' : '';
}

export function folderChipLabel(project: ShellProject, folder: ShellFolder): string {
  const branch = folderBranch(project, folder);
  return branch ? `${pathBasename(folder.path)} · ${branch}` : pathBasename(folder.path);
}

/** Folders card: "worktree · main", "in place · main · modified", or "in place". */
export function folderModeText(project: ShellProject, folder: ShellFolder): string {
  const g = folderGit(project, folder);
  const dirty = g?.git && g.dirty ? ' · modified' : '';
  if (folder.mode === 'worktree') return `worktree · ${folder.branch || ''}${dirty}`;
  return g?.git ? `in place · ${g.branch}${dirty}` : 'in place';
}

/** Settings row: branch and dirty marker, then where the folder came from or lives. */
export function folderSettingsText(project: ShellProject, folder: ShellFolder): string {
  const g = folderGit(project, folder);
  const dirty = g?.git && g.dirty ? ' · modified' : '';
  if (folder.mode === 'worktree') return `on ${folder.branch || ''}${dirty} · from ${(folder.sourcePath) || ''}`;
  return g?.git ? `on ${g.branch}${dirty} · ${folder.path}` : folder.path;
}

/** The header chip's label: the folder's name, then its branch in bold. */
export function FolderChipLabel({ project, folder }: { project: ShellProject; folder: ShellFolder }): ReactElement {
  const branch = folderBranch(project, folder);
  return (
    <>
      <span className="ws-chip-name">{pathBasename(folder.path)}</span>
      {branch ? (
        <>
          <span className="ws-chip-sep">{' · '}</span>
          <b className="ws-chip-branch">{branch}</b>
        </>
      ) : null}
    </>
  );
}

/** A folder of the project's header: its name and branch, the repository's page, and the button that detaches it. */
export function FolderChip({ project, folder, label }: { project: ShellProject; folder: ShellFolder; label?: ReactNode }): ReactElement {
  const isWorktree = folder.mode === 'worktree';
  const icon = isWorktree ? PICONS.branch(12) : PICONS.folder(12);
  return (
    <span className={`ws-chip ws-chip--folder mono ${isWorktree ? 'ws-chip--worktree' : ''}`} data-path={folder.path} title={folder.path}>
      <Icon svg={icon} />
      <span className="ws-chip-label">{label}</span>
      {maybe.repoWebLinkHtml ? htmlElements(maybe.repoWebLinkHtml(folder.path)) : null}
      <button
        type="button"
        className="ws-chip-x"
        title="Detach from the project"
        aria-label={`Detach ${pathBasename(folder.path)}`}
        onClick={(e) => {
          const target = (project.folders || []).find(f => f.path === rowPath(e.currentTarget));
          if (target) call.detachFolderFlow(project, target);
        }}
      >
        <Icon svg={PICONS.x(10)} />
      </button>
    </span>
  );
}

/** The detach buttons under `root`: each asks about the folder its row or chip names. */
export function bindDetachButtons(project: ShellProject, root: ParentNode, selector: string): void {
  root.querySelectorAll<HTMLElement>(selector).forEach(btn => {
    btn.onclick = () => {
      const folder = (project.folders || []).find(f => f.path === rowPath(btn));
      if (folder) call.detachFolderFlow(project, folder);
    };
  });
}

/** Draw the labels of the folder chips under `root` (a chip's label is a root of its own). */
export function paintFolderChipLabels(project: ShellProject, root: ParentNode): void {
  for (const folder of project.folders || []) {
    const sel = `[data-path="${CSS.escape(folder.path)}"]`;
    root.querySelectorAll(`.ws-chip${sel} .ws-chip-label`).forEach(el => {
      mountIsland(el, <FolderChipLabel project={project} folder={folder} />, { sync: true });
    });
  }
}

/** Fetch git state for the project's folders unless the cache is fresh and covers every folder. Resolves true when something changed. */
export async function loadProjectGit(project: ShellProject, { force = false }: { force?: boolean } = {}): Promise<boolean> {
  const cached = ui().git.get(project.id);
  const covers = !!cached && (project.folders || []).every(f => f.path in (cached.byPath || {}));
  if (!force && covers && Date.now() - cached.at < GIT_STATUS_TTL_MS) return false;
  let result: Awaited<ReturnType<typeof window.api.getProjectGitStatus>> = null;
  try { result = await window.api.getProjectGitStatus(project.id, { force }); } catch { /* the git state is a hint */ }
  if (!result || !result.ok) return false;
  const changed = JSON.stringify(cached?.byPath || null) !== JSON.stringify(result.byPath);
  ui().git.set(project.id, { at: Date.now(), ...(result.byPath && { byPath: result.byPath }) });
  return changed;
}

/** Patch the folder chips and rows in place, so a refresh never disturbs a field being edited. */
export function applyGitStatus(project: ShellProject): void {
  const viewer = present(projectViewerEl(), 'project page');
  paintFolderChipLabels(project, viewer);
  for (const folder of project.folders || []) {
    const sel = `[data-path="${CSS.escape(folder.path)}"]`;
    viewer.querySelectorAll(`.ws-frow${sel}[data-detail="mode"] .ws-card-meta`).forEach(el => { el.textContent = own.folderModeText(project, folder); });
    viewer.querySelectorAll(`.ws-frow${sel}[data-detail="settings"] .ws-frow-detail`).forEach(el => { el.textContent = own.folderSettingsText(project, folder); });
  }
}
