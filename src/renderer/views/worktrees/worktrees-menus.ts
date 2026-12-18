// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's context menus: typed twins of the item builders of
// the former legacy/project-worktrees-view.js (wtRunningMenuItems, wtSessionMenuItems,
// wtFolderFor, wtRowMenuItems, wtRepoMenuItems, wtPickRepository). They return
// the same item specs showContextMenu() takes (labels, icons, separators,
// disabled flags, submenus); each click runs the same action, looked up when
// the item is clicked (the tab's wtActions, the dialogs, page-deps.ts). The
// session and path helpers (wtSessionTitle,
// wtSessionActivity, wtSessionHint, wtRunningSessionItems) are worktrees-list.ts's.
import { LAUNCH_CLIS, cliIconClass, harnessIcon, harnessLabel } from '../../ui/utils';
import { selectSession } from '../stopped-session/stopped-session';
import { pageDeps, pageHas } from './page-deps';
import { wtHomeDir } from './worktrees-actions';
import type { WtActionProject } from './worktrees-actions';
import { wtActionDialogs, wtActions } from './worktrees-tab';
import { defaultCreateHost, wtCreateDialog } from './worktrees-create-dialog';
import { wtChangesDialog } from './worktrees-changes-dialog';
import type { WtChangesProject } from './worktrees-changes-dialog';
import { wtLockDialog, wtMoveDialog, wtRemoveDialog } from './worktrees-dialogs';
import type { WtDialogProject } from './worktrees-dialogs';
import { PICONS, WT_ICONS } from './worktrees-icons';
import {
  wtCanShowChanges, wtLabel, wtOpenIcon, wtOpenLabel, wtRunningSessionItems, wtShortPath, wtShownGroups,
} from './worktrees-list';
import type { LiveSession, Worktree, WorktreeRepo, WorktreesState } from './worktrees-list';

/** One item of a context menu, as showContextMenu() reads it. */
export interface WtMenuItem {
  head?: string;
  sep?: boolean;
  label?: string;
  icon?: string;
  hint?: string;
  muted?: boolean;
  danger?: boolean;
  disabled?: boolean;
  submenu?: WtMenuItem[];
  onClick?: () => unknown;
}

/** The project the menus act on (what the legacy actions take as `project`). */
export interface WtMenuProject {
  id?: string;
  folders?: ({ path?: string } | null | undefined)[] | null;
  [key: string]: unknown;
}

/** One of the project's attached folders. */
export interface WtFolder {
  path: string;
  [key: string]: unknown;
}

// Icons of legacy PICONS that worktrees-icons.ts does not carry.
const MENU_PICONS = {
  trash: (s = 14): string => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>`,
  search: (s = 13): string => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
};

const terminalIcon = (size: number): string => pageDeps.terminalIcon(size);

/** The project as the actions and the dialogs type it (they read its id and folders). */
const asAction = (project: WtMenuProject): WtActionProject => project as WtActionProject;
const asDialog = (project: WtMenuProject): WtDialogProject => project as unknown as WtDialogProject;
const asChanges = (project: WtMenuProject): WtChangesProject => project as unknown as WtChangesProject;

/** The title of a menu is the name of the running sessions' worktree. */
export function wtRunningMenuItems(wt: Worktree, live: readonly LiveSession[] | null | undefined): WtMenuItem[] {
  return [
    { head: `Open a session running in ${wtLabel(wt)}` },
    ...wtRunningSessionItems(live).map(item => ({
      label: item.label,
      icon: item.icon,
      hint: item.hint,
      // the chain: a project window wraps it to relay to the main window
      onClick: () => selectSession(item.session as never),
    })),
  ];
}

/** "New session": one entry per CLI, a terminal, and the CLIs again to configure the session first. */
export function wtSessionMenuItems(project: WtMenuProject, wt: Worktree): WtMenuItem[] {
  const clis = LAUNCH_CLIS;
  return [
    ...clis.map(cli => ({
      label: harnessLabel(cli),
      icon: harnessIcon(cli, 14, cliIconClass(cli)),
      onClick: () => wtActions().startSession(asAction(project), wt, cli),
    })),
    { label: 'Terminal', icon: terminalIcon(14), onClick: () => wtActions().startSession(asAction(project), wt, 'terminal') },
    { sep: true },
    ...clis.map(cli => ({
      label: `${harnessLabel(cli)}, configure…`,
      muted: true,
      onClick: () => pageDeps.showNewSessionDialog(wtActions().launchTarget(asAction(project), wt), cli),
    })),
  ];
}

/**
 * The attached folder of the project that is this worktree (by git's path or
 * the path it was attached under); the project folder, as the Git tab lists it,
 * when the worktree is that.
 */
export function wtFolderFor(project: WtMenuProject, wt: Worktree): WtFolder | null {
  const attached = ((project.folders || []) as WtFolder[]).find(f => f.path === wt.path || (!!wt.attachedPath && f.path === wt.attachedPath)) || null;
  if (attached || !wt.projectFolder) return attached;
  return typeof project.root === 'string' && project.root ? { path: project.root } : { path: wt.path };
}

/** The menu of a worktree's row. */
export function wtRowMenuItems(project: WtMenuProject, repo: WorktreeRepo, wt: Worktree, live: readonly LiveSession[] = []): WtMenuItem[] {
  const items: WtMenuItem[] = [{ head: wtLabel(wt) }];
  // The sessions running here: one opens straight away, several from a submenu.
  const running: WtMenuItem[] = wtRunningSessionItems(live).map(item => ({
    label: item.label,
    icon: item.icon,
    hint: item.hint,
    onClick: () => selectSession(item.session as never),
  }));
  if (running.length === 1) items.push({ ...running[0], label: `Open “${running[0].label}”` });
  else if (running.length > 1) items.push({ label: 'Open a running session', icon: terminalIcon(13), hint: `${running.length} here`, submenu: running });
  if (running.length) items.push({ sep: true });
  if (wt.exists) {
    items.push({ label: 'New session', icon: PICONS.plus(13), submenu: wtSessionMenuItems(project, wt) });
    if (wtCanShowChanges(wt)) items.push({ label: 'Uncommitted and unpushed…', icon: WT_ICONS.gitGraph(13), onClick: () => wtChangesDialog(asChanges(project), repo, wt) });
    items.push({ label: wtOpenLabel(), icon: wtOpenIcon(13), onClick: () => wtActions().openFolder(asAction(project), wt.path) });
  }
  items.push({ label: 'Copy path', icon: WT_ICONS.copy(13), onClick: () => wtActions().copyPath(asAction(project), wt.path) });
  const folder = wtFolderFor(project, wt);
  items.push({
    label: 'Show in the GitHub tab', icon: PICONS.branch(13), disabled: !folder,
    hint: folder ? '' : 'attach it first', onClick: () => wtActions().openInGitTab(asAction(project), folder),
  });
  if (pageHas.gitGraph) {
    items.push({
      label: 'Show in the Git Graph', icon: WT_ICONS.merge(13), disabled: !folder,
      hint: folder ? '' : 'attach it first', onClick: () => wtActions().openInGitGraph(asAction(project), folder),
    });
  }
  // What this worktree's branch changes against its base, in the code graph (project-knowledge-links.js).
  if (pageHas.impact && !wt.isMain) {
    items.push({
      label: 'Impact in Node Knowledge', icon: MENU_PICONS.search(13), disabled: !folder,
      hint: folder ? 'the branch against its base' : 'attach it first',
      onClick: () => pageDeps.knOpenImpact(project, (folder as WtFolder).path, 'branch', ''),
    });
  }
  // The project folder is the project's already: nothing to attach, detach, move or remove.
  if (wt.projectFolder && !wt.attached) return items;
  items.push(wt.attached
    ? { label: 'Detach from project', icon: WT_ICONS.unlink(13), hint: 'keeps the folder', onClick: () => wtActions().detach(asAction(project), repo, wt) }
    : { label: 'Attach to project', icon: WT_ICONS.link(13), disabled: !wt.exists, onClick: () => wtActions().attach(asAction(project), wt) });
  if (wt.isMain || wt.projectFolder) return items;
  items.push({ sep: true });
  items.push(wt.locked
    ? { label: 'Unlock', icon: WT_ICONS.unlock(13), onClick: () => wtActions().unlock(asAction(project), wt) }
    : { label: 'Lock…', icon: WT_ICONS.lock(13), onClick: () => wtLockDialog(asDialog(project), wt) });
  items.push({ label: 'Move…', icon: WT_ICONS.move(13), disabled: !!wt.locked || !wt.exists, hint: wt.locked ? 'locked' : '', onClick: () => wtMoveDialog(asDialog(project), wt) });
  items.push({ label: 'Repair', icon: WT_ICONS.wrench(13), onClick: () => wtActions().repair(asAction(project), repo, [wt.path]) });
  items.push({ sep: true });
  items.push({ label: wt.exists ? 'Remove…' : 'Remove record…', icon: MENU_PICONS.trash(13), danger: true, onClick: () => wtRemoveDialog(asDialog(project), repo, wt) });
  return items;
}

/** The menu of a repository's header. */
export function wtRepoMenuItems(project: WtMenuProject, repo: WorktreeRepo): WtMenuItem[] {
  const items: WtMenuItem[] = [{ head: repo.name }];
  if (!repo.error) {
    items.push(
      { label: 'New worktree…', icon: PICONS.plus(13), onClick: () => wtCreateDialog(asDialog(project), repo, defaultCreateHost, wtHomeDir()) },
      { label: 'Remove merged…', icon: WT_ICONS.merge(13), onClick: () => wtActionDialogs().merged(asAction(project), repo) },
      { label: 'Prune…', icon: WT_ICONS.prune(13), onClick: () => wtActionDialogs().prune(asAction(project), repo) },
      { label: 'Repair all', icon: WT_ICONS.wrench(13), onClick: () => wtActions().repair(asAction(project), repo, []) },
      { label: 'Repair a moved folder…', icon: WT_ICONS.wrench(13), onClick: () => wtActions().repairMoved(asAction(project), repo) },
      { sep: true },
    );
  }
  items.push(
    { label: wtOpenLabel(), icon: wtOpenIcon(13), onClick: () => wtActions().openFolder(asAction(project), repo.mainPath) },
    { label: 'Copy path', icon: WT_ICONS.copy(13), onClick: () => wtActions().copyPath(asAction(project), repo.mainPath) },
  );
  return items;
}

/**
 * One repository: run fn on it; several shown: ask which of them first. The
 * tab's state (legacy wtTabState(project.id)) and the home folder (for the
 * paths' hints) are the caller's to give.
 */
export function wtPickRepository<R>(state: WorktreesState, anchor: unknown, fn: (repo: WorktreeRepo) => R, homeDir = ''): R | undefined {
  const repos = wtShownGroups(state).filter(repo => !repo.error);
  if (repos.length === 1) return fn(repos[0]);
  pageDeps.showContextMenu([
    { head: 'Repository' },
    ...repos.map(repo => ({ label: repo.name, hint: wtShortPath(repo.mainPath, homeDir), icon: PICONS.folder(13), onClick: () => fn(repo) })),
  ], { anchor });
  return undefined;
}
