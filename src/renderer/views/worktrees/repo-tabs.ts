// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The row of repository tabs at the top of the Git tab's History, Pull
// Requests, Worktrees and Actions views: typed twins of the pure helpers of
// the former git-repo-tabs.js, with the same names and the same results. The
// colors and the selection rules are the shared modules the legacy page loads
// as RepoColors and RepoSelection (shared), imported here.
//
// The selection is { primary, paths }; a view keeps it as state.selectedRepo
// (the primary) and state.selectedRepos (every path shown).
import { repoColorMap } from '../../../../shared/src/repo-colors';
import { normalizeRepoSelection, selectOnlyRepo, toggleRepoInSelection } from '../../../../shared/src/repo-selection';
import type { RepoSelection } from '../../../../shared/src/repo-selection';
import { textOr } from '../../../common/unknown-values';
import { escapeAttr, escapeHtml } from '../../ui/utils';

/** A repository of a project: its path, and what the tab shows and says. */
export interface RepoTabRepo {
  path: string;
  label?: string;
  title?: string;
  /** The key its color is picked by, when it is not the path. */
  colorKey?: string;
}

/** The folders and root a project's repositories come from. */
export interface RepoColorProject {
  folders?: ({ path?: string } | null | undefined)[] | null;
  root?: string | null;
}

/** What a view keeps of the selection. */
export interface RepoSelectionState {
  selectedRepo?: string | null;
  selectedRepos?: string[] | null;
}

export interface RepoTabsOpts {
  /** Show the checkboxes (History, Pull Requests, Worktrees). */
  multi?: boolean;
  /** { path: color }. */
  colors?: Record<string, string> | null;
}

export type { RepoSelection };

/** legacy projects-view.js pathBasename: the last part of a path (the path itself when it has none). */
function pathBasename(p: string): string {
  const parts = textOr(p).split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

/** The paths of a project's folders, in their order, then its root when no folder is it. */
function projectPaths(project: RepoColorProject | null | undefined): string[] {
  const paths = ((project && project.folders) || []).map((folder) => folder && folder.path).filter((path): path is string => !!path);
  if (project && project.root && !paths.includes(project.root)) paths.push(project.root);
  return paths;
}

/** { path: color } for a project's repositories: its folders first, in their order, then any other repository listed. */
export function gitRepoColors(project: RepoColorProject | null | undefined, repos: readonly (RepoTabRepo | null | undefined)[] | null | undefined): Record<string, string> {
  const paths = projectPaths(project);
  for (const repo of repos || []) {
    const path = repo && (repo.colorKey || repo.path);
    if (path && !paths.includes(path)) paths.push(path);
  }
  return repoColorMap(paths);
}

export function gitRepoTabLabel(repo: RepoTabRepo): string {
  return repo.label || pathBasename(repo.path) || repo.path;
}

/** The view's selection, as { primary, paths }, made valid for the repositories it lists. */
export function gitRepoSelectionOf(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined): RepoSelection {
  const available = (repos || []).map((repo) => repo.path);
  const selection = { primary: state.selectedRepo || null, paths: Array.isArray(state.selectedRepos) ? state.selectedRepos : [] };
  return normalizeRepoSelection(available, selection);
}

export function gitSetRepoSelection(state: RepoSelectionState, selection: Partial<RepoSelection>): void {
  state.selectedRepo = selection.primary || null;
  state.selectedRepos = [...(selection.paths || [])];
}

/** The repositories a view shows, in its order: the selected ones, or the primary alone. */
export function gitShownRepos<T extends RepoTabRepo>(state: RepoSelectionState, repos: readonly T[] | null | undefined): T[] {
  const selection = gitRepoSelectionOf(state, repos);
  return (repos || []).filter((repo) => selection.paths.includes(repo.path));
}

export function gitIsMultiRepo(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined): boolean {
  return gitShownRepos(state, repos).length > 1;
}

/** What every tab of the row is drawn from. */
interface TabsLook {
  multi: boolean;
  shown: ReadonlySet<string>;
  primary: string | null | undefined;
  colors: Record<string, string>;
}

function tabClasses(multi: boolean, checked: boolean, primary: boolean): string {
  const classes = ['gg-repo-option'];
  if (checked) classes.push('active');
  if (multi && checked) classes.push('checked');
  if (primary) classes.push('primary');
  return classes.join(' ');
}

/** The box of a tab, where repositories can be shown beside each other. */
function tabCheckHtml(index: number, label: string, checked: boolean): string {
  const ticked = checked ? 'checked ' : '';
  const name = checked ? `Hide ${label}` : `Also show ${label}`;
  const title = checked ? 'Hide this repository' : 'Also show this repository';
  return `<input type="checkbox" class="gg-repo-check" data-index="${index}" ${ticked}aria-label="${escapeAttr(name)}" title="${escapeAttr(title)}">`;
}

/** One repository's tab: its box when it can be shown beside others, and its name. */
function tabHtml(repo: RepoTabRepo, index: number, { multi, shown, primary, colors }: TabsLook): string {
  const label = gitRepoTabLabel(repo);
  const checked = multi ? shown.has(repo.path) : repo.path === primary;
  const color = colors[repo.colorKey || repo.path];
  const classes = tabClasses(multi, checked, repo.path === primary);
  const style = color ? ` style="--repo-color:${escapeAttr(color)}"` : '';
  const check = multi ? tabCheckHtml(index, label, checked) : '';
  return `<div class="${classes}" data-index="${index}"${style}>${check}<button type="button" class="gg-repo-name" data-index="${index}" role="tab" aria-selected="${checked}" title="${escapeAttr(repo.title || repo.path)}">${escapeHtml(label)}</button></div>`;
}

/** The row around the tabs. */
function pickerHtml(multi: boolean, several: boolean, tabs: string): string {
  const classes = ['gg-repo-picker'];
  if (multi) classes.push('gg-repo-picker--multi');
  if (several) classes.push('is-multi');
  const selectable = multi ? ' aria-multiselectable="true"' : '';
  return `<div class="${classes.join(' ')}" role="tablist" aria-label="Repositories"${selectable}>${tabs}</div>`;
}

/**
 * The tabs as a string, or '' with one repository or none: what the legacy
 * gitRepoTabsHtml returns (RepoTabs.tsx renders the same markup).
 */
export function gitRepoTabsHtml(repos: readonly RepoTabRepo[] | null | undefined, selection: Partial<RepoSelection> | null | undefined, opts: RepoTabsOpts = {}): string {
  const list = repos || [];
  if (list.length <= 1) return '';
  const multi = !!opts.multi;
  const shown = new Set((selection && selection.paths) || []);
  const look: TabsLook = { multi, shown, primary: selection && selection.primary, colors: opts.colors || {} };
  const tabs = list.map((repo, index) => tabHtml(repo, index, look)).join('');
  return pickerHtml(multi, multi && shown.size > 1, tabs);
}

/** Applies a name click to a view's state; true when the selection changed. */
export function gitRepoSelectOnly(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined, repo: RepoTabRepo): boolean {
  const before = gitRepoSelectionOf(state, repos);
  if (before.primary === repo.path && before.paths.length === 1) return false;
  gitSetRepoSelection(state, selectOnlyRepo(repo.path));
  return true;
}

/** Applies a checkbox click to a view's state; true when the selection changed. */
export function gitRepoToggle(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined, repo: RepoTabRepo): boolean {
  const before = gitRepoSelectionOf(state, repos);
  const after = toggleRepoInSelection(
    before,
    repo.path,
    (repos || []).map((r) => r.path),
  );
  if (after.paths.length === before.paths.length && after.primary === before.primary) return false;
  gitSetRepoSelection(state, after);
  return true;
}

/** What the tabs' clicks call (legacy gitWireRepoTabs handlers). */
export interface RepoTabsHandlers {
  /** A click on a repository's name. */
  onOnly?: (repo: RepoTabRepo) => void;
  /** A click on a checkbox; false when nothing changed, and the box goes back as it was. */
  onToggle?: (repo: RepoTabRepo) => unknown;
}

/**
 * Wires tabs painted from gitRepoTabsHtml: onOnly(repo) on a name, onToggle(repo)
 * on a checkbox. onToggle returns false when nothing changed (the last
 * repository shown cannot be taken away), and the checkbox goes back as it was.
 */
export function gitWireRepoTabs(container: ParentNode | null | undefined, repos: readonly RepoTabRepo[] | null | undefined, handlers: RepoTabsHandlers = {}): void {
  if (!container) return;
  container.querySelectorAll<HTMLElement>('.gg-repo-name').forEach((button) => {
    const repo = (repos || [])[Number(button.dataset.index)];
    if (!repo) return;
    button.onclick = () => {
      if (handlers.onOnly) handlers.onOnly(repo);
    };
  });
  container.querySelectorAll<HTMLInputElement>('.gg-repo-check').forEach((box) => {
    const repo = (repos || [])[Number(box.dataset.index)];
    if (!repo) return;
    box.onclick = (event) => {
      event.stopPropagation();
      const changed = handlers.onToggle ? handlers.onToggle(repo) : false;
      if (changed === false) box.checked = !box.checked;
    };
  });
}
