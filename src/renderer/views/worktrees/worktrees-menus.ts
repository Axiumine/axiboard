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
import { present } from '../../../common/present';
import { LAUNCH_CLIS, cliIconClass, harnessIcon, harnessLabel } from '../../ui/utils';
import { selectSession } from '../stopped-session/stopped-session';
import { pageDeps, pageHas } from './page-deps';
import { wtHomeDir } from './worktrees-actions';
import type { WtActionProject } from './worktrees-actions';
import { wtActionDialogs, wtActions } from './wt-actions';
import { defaultCreateHost, wtCreateDialog } from './worktrees-create-dialog';
import { wtChangesDialog } from './worktrees-changes-dialog';
import { wtFolderFor } from './worktrees-pick';
import { wtLockDialog, wtMoveDialog, wtRemoveDialog } from './worktrees-dialogs';
import { PICONS, WT_ICONS } from './worktrees-icons';
import { wtCanShowChanges, wtLabel, wtOpenIcon, wtOpenLabel, wtRunningSessionItems, wtShortPath, wtShownGroups } from './worktrees-list';
import type { LiveSession, Worktree, WorktreeRepo, WorktreesState } from './worktrees-list';
import { wtIsHg, wtToolName } from './worktrees-vcs';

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
export type WtMenuProject = WtActionProject;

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

/** An entry per session running in a worktree, which opens it. */
function runningSessionEntries(live: readonly LiveSession[] | null | undefined): WtMenuItem[] {
  return wtRunningSessionItems(live).map((item) => ({
    label: item.label,
    icon: item.icon,
    hint: item.hint,
    // the chain: a project window wraps it to relay to the main window
    onClick: () => selectSession(item.session),
  }));
}

/** The title of a menu is the name of the running sessions' worktree. */
export function wtRunningMenuItems(wt: Worktree, live: readonly LiveSession[] | null | undefined): WtMenuItem[] {
  return [{ head: `Open a session running in ${wtLabel(wt)}` }, ...runningSessionEntries(live)];
}

/** "New session": one entry per CLI, a terminal, and the CLIs again to configure the session first. */
export function wtSessionMenuItems(project: WtMenuProject, wt: Worktree): WtMenuItem[] {
  const clis = LAUNCH_CLIS;
  return [
    ...clis.map((cli) => ({
      label: harnessLabel(cli),
      icon: harnessIcon(cli, 14, cliIconClass(cli)),
      onClick: () => wtActions().startSession(project, wt, cli),
    })),
    { label: 'Terminal', icon: terminalIcon(14), onClick: () => wtActions().startSession(project, wt, 'terminal') },
    { sep: true },
    ...clis.map((cli) => ({
      label: `${harnessLabel(cli)}, configure…`,
      muted: true,
      onClick: () => pageDeps.showNewSessionDialog(wtActions().launchTarget(project, wt), cli),
    })),
  ];
}

/** The sessions running in the worktree: one opens straight away, several from a submenu. */
function runningRows(live: readonly LiveSession[]): WtMenuItem[] {
  const running = runningSessionEntries(live);
  const [only] = running;
  if (!only) return [];
  const open: WtMenuItem = running.length === 1 ? { ...only, label: `Open “${only.label}”` } : { label: 'Open a running session', icon: terminalIcon(13), hint: `${running.length} here`, submenu: running };
  return [open, { sep: true }];
}

/** What needs the worktree's folder on disk. */
function folderRows(project: WtMenuProject, repo: WorktreeRepo, wt: Worktree): WtMenuItem[] {
  const items: WtMenuItem[] = [{ label: 'New session', icon: PICONS.plus(13), submenu: wtSessionMenuItems(project, wt) }];
  if (wtCanShowChanges(wt)) items.push({ label: 'Uncommitted and unpushed…', icon: WT_ICONS.gitGraph(13), onClick: () => wtChangesDialog(project, repo, wt) });
  items.push({ label: wtOpenLabel(), icon: wtOpenIcon(13), onClick: () => wtActions().openFolder(project, wt.path) });
  return items;
}

/** The worktree in the Git tab and its graph, which need its folder attached. */
function gitViewRows(project: WtMenuProject, folder: WtFolder | null): WtMenuItem[] {
  const items: WtMenuItem[] = [
    {
      label: `Show in the ${wtToolName(project.id)} tab`,
      icon: PICONS.branch(13),
      disabled: !folder,
      hint: folder ? '' : 'attach it first',
      onClick: () => wtActions().openInGitTab(project, folder),
    },
  ];
  if (pageHas.gitGraph) {
    items.push({
      label: wtIsHg(project.id) ? 'Show in the Graph' : 'Show in the Git Graph',
      icon: WT_ICONS.merge(13),
      disabled: !folder,
      hint: folder ? '' : 'attach it first',
      onClick: () => wtActions().openInGitGraph(project, folder),
    });
  }
  return items;
}

/** What this worktree's branch changes against its base, in the code graph (project-knowledge-links.js). */
function impactRows(project: WtMenuProject, wt: Worktree, folder: WtFolder | null): WtMenuItem[] {
  if (!pageHas.impact || wt.isMain || wtIsHg(project.id)) return [];
  return [
    {
      label: 'Impact in Node Knowledge',
      icon: MENU_PICONS.search(13),
      disabled: !folder,
      hint: folder ? 'the branch against its base' : 'attach it first',
      onClick: () => pageDeps.knOpenImpact(project, present(folder, 'folder').path, 'branch', ''),
    },
  ];
}

/** Attach the worktree to the project, or detach it. */
function attachRow(project: WtMenuProject, repo: WorktreeRepo, wt: Worktree): WtMenuItem {
  if (wt.attached) return { label: 'Detach from project', icon: WT_ICONS.unlink(13), hint: 'keeps the folder', onClick: () => wtActions().detach(project, repo, wt) };
  return { label: 'Attach to project', icon: WT_ICONS.link(13), disabled: !wt.exists, onClick: () => wtActions().attach(project, wt) };
}

/** The menu of a worktree's row. */
export function wtRowMenuItems(project: WtMenuProject, repo: WorktreeRepo, wt: Worktree, live: readonly LiveSession[] = []): WtMenuItem[] {
  const items: WtMenuItem[] = [{ head: wtLabel(wt) }, ...runningRows(live)];
  if (wt.exists) items.push(...folderRows(project, repo, wt));
  items.push({ label: 'Copy path', icon: WT_ICONS.copy(13), onClick: () => wtActions().copyPath(project, wt.path) });
  const folder = wtFolderFor(project, wt);
  items.push(...gitViewRows(project, folder), ...impactRows(project, wt, folder));
  // The project folder is the project's already: nothing to attach, detach, move or remove.
  if (wt.projectFolder && !wt.attached) return items;
  items.push(attachRow(project, repo, wt));
  if (wt.isMain || wt.projectFolder) return items;
  return [...items, ...wtManageItems(project, repo, wt)];
}

/** Lock, move, repair and remove a worktree; a Mercurial share is only moved and removed. */
function wtManageItems(project: WtMenuProject, repo: WorktreeRepo, wt: Worktree): WtMenuItem[] {
  const hg = wtIsHg(project.id);
  const lock: WtMenuItem = wt.locked ? { label: 'Unlock', icon: WT_ICONS.unlock(13), onClick: () => wtActions().unlock(project, wt) } : { label: 'Lock…', icon: WT_ICONS.lock(13), onClick: () => wtLockDialog(project, wt) };
  const move: WtMenuItem = { label: 'Move…', icon: WT_ICONS.move(13), disabled: !!wt.locked || !wt.exists, hint: wt.locked ? 'locked' : '', onClick: () => wtMoveDialog(project, wt) };
  const repair: WtMenuItem = { label: 'Repair', icon: WT_ICONS.wrench(13), onClick: () => wtActions().repair(project, repo, [wt.path]) };
  const remove: WtMenuItem = { label: wt.exists ? 'Remove…' : 'Remove record…', icon: MENU_PICONS.trash(13), danger: true, onClick: () => wtRemoveDialog(project, repo, wt) };
  return [{ sep: true }, ...(hg ? [move] : [lock, move, repair]), { sep: true }, remove];
}

/** What keeps git's records of a repository's worktrees in order. */
function wtUpkeepItems(project: WtMenuProject, repo: WorktreeRepo): WtMenuItem[] {
  return [
    { label: 'Prune…', icon: WT_ICONS.prune(13), onClick: () => wtActionDialogs().prune(project, repo) },
    { label: 'Repair all', icon: WT_ICONS.wrench(13), onClick: () => wtActions().repair(project, repo, []) },
    { label: 'Repair a moved folder…', icon: WT_ICONS.wrench(13), onClick: () => wtActions().repairMoved(project, repo) },
  ];
}

/** The menu of a repository's header. */
export function wtRepoMenuItems(project: WtMenuProject, repo: WorktreeRepo): WtMenuItem[] {
  const items: WtMenuItem[] = [{ head: repo.name }];
  if (!repo.error) {
    items.push({ label: 'New worktree…', icon: PICONS.plus(13), onClick: () => wtCreateDialog(project, repo, defaultCreateHost, wtHomeDir()) }, { label: 'Remove merged…', icon: WT_ICONS.merge(13), onClick: () => wtActionDialogs().merged(project, repo) }, ...(wtIsHg(project.id) ? [] : wtUpkeepItems(project, repo)), {
      sep: true,
    });
  }
  items.push({ label: wtOpenLabel(), icon: wtOpenIcon(13), onClick: () => wtActions().openFolder(project, repo.mainPath) }, { label: 'Copy path', icon: WT_ICONS.copy(13), onClick: () => wtActions().copyPath(project, repo.mainPath) });
  return items;
}

/**
 * One repository: run fn on it; several shown: ask which of them first. The
 * tab's state (legacy wtTabState(project.id)) and the home folder (for the
 * paths' hints) are the caller's to give.
 */
export function wtPickRepository<R>(state: WorktreesState, anchor: Element | null, fn: (repo: WorktreeRepo) => R, homeDir = ''): R | undefined {
  const repos = wtShownGroups(state).filter((repo) => !repo.error);
  if (repos.length === 1) return fn(present(repos[0], 'repository'));
  pageDeps.showContextMenu([{ head: 'Repository' }, ...repos.map((repo) => ({ label: repo.name, hint: wtShortPath(repo.mainPath, homeDir), icon: PICONS.folder(13), onClick: () => fn(repo) }))], { anchor });
  return undefined;
}

export { wtFolderFor } from './worktrees-pick';
