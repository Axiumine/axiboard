// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's list: typed twins of the pure helpers of
// the former project-worktrees-view.js (its first 600 lines: order, filter, search,
// the repositories to paint, the sessions running in each worktree, what a row
// says), with the same names minus nothing and the same results. The markup is
// WorktreesList.tsx's. The page's state (activePtyIds, sessionMap, activeSessionId:
// app/shell/state.ts) and calls (sessionTitle, sessionActivity, cliIcon, the
// icons: page-deps.ts) are read when a function runs, never when the module loads.
import { maybe } from '../../../common/maybe';
import { textOr } from '../../../common/unknown-values';
import { app, sessionMap } from '../../app/shell/state';
import { formatDate } from '../../ui/utils';
import { pageDeps } from './page-deps';
import { gitRepoColors } from './repo-tabs';
import type { RepoSelection, RepoTabRepo } from './repo-tabs';
import { WT_ACTIVITY_LABELS, WT_ACTIVITY_ORDER, WT_FILTERS, WT_KIND_HELP, WT_KIND_LABELS } from './worktrees-data';
import { wtFilterMatches, wtMatches } from './worktrees-filter';
import type { LiveByPath, LiveSession, Worktree, WorktreeRepo, WorktreesProject, WorktreesState } from './worktrees-data';

export * from './worktrees-data';
export * from './worktrees-filter';

// --- Paths (projects-view.js pathBasename and isPathInside) ---

export function pathBasename(p: string): string;
export function pathBasename(p: string | null | undefined): string | null | undefined;
export function pathBasename(p: string | null | undefined): string | null | undefined {
  const parts = textOr(p).split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function isPathInside(child: string | null | undefined, root: string | null | undefined): boolean {
  if (!child || !root) return false;
  if (child === root) return true;
  return child.startsWith(root + '/') || child.startsWith(root + '\\');
}

// --- Small helpers ---

export function wtPlural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** What a row is called: the branch, the short hash when detached, or the folder. */
export function wtLabel(wt: Worktree): string {
  if (wt.bare) return 'bare repository';
  if (wt.branch) return wt.branch;
  if (wt.detached && wt.head) return wt.head.slice(0, 8);
  return pathBasename(wt.path);
}

type PageApiBits = { platform?: string; getWorktreeChanges?: unknown } | undefined;

const windowApi = (): PageApiBits => (typeof window !== 'undefined' ? window.api : undefined);

export function wtFileManager(platform: string | undefined = windowApi()?.platform): string {
  if (platform === 'darwin') return 'Finder';
  return platform === 'win32' ? 'Explorer' : 'File Manager';
}

export function wtOpenLabel(platform?: string): string {
  return `Open in ${wtFileManager(platform ?? windowApi()?.platform)}`;
}

/** The icon of "Open in Finder…": a folder opening in the file manager. */
export function wtOpenIcon(size = 13): string {
  return pageDeps.folderOpenIcon(size);
}

/** A path with the home folder as "~". */
export function wtShortPath(p: string | null | undefined, homeDir = ''): string {
  const text = textOr(p);
  if (homeDir && (text === homeDir || isPathInside(text, homeDir))) return '~' + text.slice(homeDir.length);
  return text;
}

/**
 * Where a worktree sits, short: relative to the folder that holds its
 * repository (app.worktrees/feat, app/.claude/worktrees/fix), else with ~.
 */
export function wtRowPath(wt: Worktree, repo: WorktreeRepo | null | undefined, homeDir = ''): string {
  const base = textOr(repo?.mainPath).replace(/\.git$/i, '');
  const parent = base.split(/[\\/]/).slice(0, -1).join('/');
  if (parent && isPathInside(wt.path, parent) && wt.path !== parent) return wt.path.slice(parent.length + 1);
  return wtShortPath(wt.path, homeDir);
}

/** Whether a row can show its uncommitted files: a checkout on disk, and a main process that reads them. */
export function wtCanShowChanges(wt: Worktree, hasChangesApi: boolean = typeof windowApi()?.getWorktreeChanges === 'function'): boolean {
  return !!wt.exists && !wt.bare && hasChangesApi;
}

// --- Repository tabs (the parts the list reads) ---

/** The key a repository's tab carries: the folder it is attached as, or its git directory when it was only found inside a folder. */
export function wtGroupKey(group: WorktreeRepo): string {
  return group.nested ? group.id : ((group.attachedFolders || [])[0] ?? group.id);
}

/** Whether a selection (folder paths, as History and Pull Requests keep it) names this repository: any folder it is attached as. */
export function wtGroupSelected(group: WorktreeRepo, paths: readonly (string | null | undefined)[] | null | undefined): boolean {
  const list = paths || [];
  return list.includes(group.id) || (group.attachedFolders || []).some((folder) => list.includes(folder));
}

/** The selection that shows this repository alone, as a click on its tab's name makes. */
export function wtSelectionForGroup(group: WorktreeRepo): RepoSelection {
  const key = wtGroupKey(group);
  return { primary: key, paths: [key] };
}

/** The repositories the list shows: those the selection names, else the first. */
export function wtShownGroups(state: WorktreesState): WorktreeRepo[] {
  const groups = state.repositories || [];
  if (groups.length <= 1) return groups;
  const paths = [...(state.selectedRepos || []), ...(state.selectedRepo ? [state.selectedRepo] : [])];
  const shown = groups.filter((group) => wtGroupSelected(group, paths));
  return shown.length ? shown : groups.slice(0, 1);
}

/** The tabs' items: one per repository. */
export function wtTabRepos(groups: readonly WorktreeRepo[] | null | undefined): RepoTabRepo[] {
  return (groups || []).map((group) => ({ path: wtGroupKey(group), label: group.name, title: group.mainPath }));
}

/** The selection in the tabs' terms: the keys of the repositories shown, and the primary's. */
export function wtTabSelection(state: WorktreesState): { primary: string | null; paths: string[] } {
  const shown = wtShownGroups(state);
  const primary = shown.find((group) => wtGroupSelected(group, [state.selectedRepo])) || shown[0];
  return { primary: primary ? wtGroupKey(primary) : null, paths: shown.map(wtGroupKey) };
}

/** Each repository's color: the same as in History for a folder, the rest after them. */
export function wtGroupColors(project: WorktreesProject | null | undefined, state: WorktreesState): Record<string, string> {
  return gitRepoColors(project, wtTabRepos(state.repositories));
}

// --- Order, filter, sessions ---

/** The main worktree stays first; the rest follow the chosen order. Missing times sort last. */
export function wtSortWorktrees(worktrees: readonly Worktree[], order: string | undefined): Worktree[] {
  const main = worktrees.filter((wt) => wt.isMain);
  const rest = worktrees.filter((wt) => !wt.isMain);
  const byName = (a: Worktree, b: Worktree) => wtLabel(a).localeCompare(wtLabel(b), undefined, { numeric: true, sensitivity: 'base' });
  const byTime =
    (field: 'created' | 'modified', direction: number) =>
    (a: Worktree, b: Worktree): number => {
      const x = a[field];
      const y = b[field];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return direction * (x - y);
    };
  if (order === 'nameAsc') rest.sort(byName);
  else if (order === 'nameDesc') rest.sort((a, b) => byName(b, a));
  else if (order === 'createdDesc') rest.sort(byTime('created', -1));
  else if (order === 'createdAsc') rest.sort(byTime('created', 1));
  else if (order === 'modifiedDesc') rest.sort(byTime('modified', -1));
  else if (order === 'modifiedAsc') rest.sort(byTime('modified', 1));
  else if (order === 'changesFirst') rest.sort((a, b) => Number(!!b.dirty) - Number(!!a.dirty) || byTime('modified', -1)(a, b));
  return [...main, ...rest];
}

export interface VisibleRepository {
  repo: WorktreeRepo;
  worktrees: Worktree[];
}

/** The filter combo's choice, and the sessions it may ask about. */
export type WtShown = Partial<{
  /** As the state keeps it: unset when nothing was chosen. */
  filter: WorktreesState['filter'];
  running: LiveByPath | null;
}>;

/**
 * The repositories to paint, each with its worktrees filtered and sorted. A
 * query that names a repository keeps all its worktrees the filter combo
 * keeps; a repository with nothing left is hidden while filtering.
 */
export function wtVisibleRepositories(repositories: readonly WorktreeRepo[] | null | undefined, query: string | null | undefined, order: string | undefined, shown: WtShown = {}): VisibleRepository[] {
  const { filter = 'all', running = null } = shown;
  const q = textOr(query).trim().toLowerCase();
  const filtering = !!filter && filter !== 'all';
  return (repositories || [])
    .map((repo) => {
      const repoMatches = q && (repo.name.toLowerCase().includes(q) || repo.mainPath.toLowerCase().includes(q));
      const worktrees = (repo.worktrees || []).filter((wt) => !q || repoMatches || wtMatches(wt, q)).filter((wt) => !filtering || wtFilterMatches(wt, filter, running));
      return { repo, worktrees: wtSortWorktrees(worktrees, order) };
    })
    .filter((group) => group.worktrees.length || (!filtering && (!q || group.repo.name.toLowerCase().includes(q))));
}

/** Where the running sessions come from: the shell's activePtyIds and sessionMap (app/shell/state.ts). */
export interface SessionSource {
  activePtyIds: Iterable<string, unknown, unknown> | undefined;
  sessionMap: { get(id: string): LiveSession | undefined } | undefined;
}

const pageSessions = (): SessionSource => ({
  activePtyIds: app.activePtyIds,
  sessionMap: sessionMap(),
});

/**
 * Every path a worktree goes by (git's and, when the project stored it another way, a symlink, that one too), each
 * with git's path, the deepest first.
 */
function worktreePaths(repositories: readonly WorktreeRepo[] | null | undefined): [string, string][] {
  const paths: [string, string][] = [];
  for (const repo of repositories || []) {
    for (const wt of repo.worktrees || []) {
      paths.push([wt.path, wt.path]);
      if (wt.attachedPath) paths.push([wt.attachedPath, wt.path]);
    }
  }
  return paths.sort((a, b) => b[0].length - a[0].length);
}

/**
 * Running sessions by worktree path. A session counts for the deepest
 * worktree it runs in, so one in .claude/worktrees/x is not also counted for
 * the main checkout around it.
 */
export function wtSessionsByWorktree(repositories: readonly WorktreeRepo[] | null | undefined, source: SessionSource = pageSessions()): LiveByPath {
  const byPath: LiveByPath = new Map();
  if (source.activePtyIds === undefined || source.sessionMap === undefined) return byPath;
  const paths = worktreePaths(repositories);
  for (const id of source.activePtyIds) {
    const session = source.sessionMap.get(id);
    if (!session?.projectPath) continue;
    const home = paths.find(([p]) => isPathInside(session.projectPath, p));
    if (!home) continue;
    // Counted under git's path, whichever of the two the session runs in.
    const list = byPath.get(home[1]);
    if (list) list.push(session);
    else byPath.set(home[1], [session]);
  }
  return byPath;
}

// --- What a row says ---

/** A badge of a row: its class, its tooltip, its text, and whether the lock icon comes before the text. */
export interface WtBadge {
  className: string;
  title: string;
  text: string;
  lockIcon?: boolean;
}

/** Where the worktree came from, when that is worth a badge. */
function kindBadges(wt: Worktree): WtBadge[] {
  const kind = WT_KIND_LABELS[String(wt.kind)];
  return kind ? [{ className: `wt-badge wt-badge--${wt.kind}`, title: WT_KIND_HELP[String(wt.kind)] ?? '', text: kind }] : [];
}

/** What ties it to the project. */
function projectBadges(wt: Worktree): WtBadge[] {
  const badges: WtBadge[] = [];
  if (wt.attached && wt.kind !== 'axiboard') badges.push({ className: 'wt-badge wt-badge--axiboard', title: 'Attached to this project', text: 'In project' });
  if (wt.projectFolder && !wt.attached) badges.push({ className: 'wt-badge wt-badge--axiboard', title: `The project folder, a ${wt.hg ? 'Mercurial' : 'Git'} repository of its own`, text: 'Project folder' });
  return badges;
}

/** What is unusual about its checkout or its folder. */
function stateBadges(wt: Worktree): WtBadge[] {
  const badges: WtBadge[] = [];
  if (wt.detached) badges.push({ className: 'wt-badge', title: wt.hg ? 'No bookmark active' : 'No branch checked out', text: 'Detached' });
  if (wt.locked) badges.push({ className: 'wt-badge wt-badge--locked', title: wt.lockReason ? `Locked: ${wt.lockReason}` : 'Locked', text: 'Locked', lockIcon: true });
  if (!wt.exists) badges.push({ className: 'wt-badge wt-badge--missing', title: wt.prunableReason || 'The folder is gone', text: 'Missing' });
  return badges;
}

export function wtBadges(wt: Worktree): WtBadge[] {
  return [...kindBadges(wt), ...projectBadges(wt), ...stateBadges(wt)];
}

/** Every time a worktree has, a line each. */
function timeLines(wt: Worktree, modified: number | null): string {
  const lines: string[] = [];
  if (modified) lines.push(`Last modified ${new Date(modified).toLocaleString()}`);
  if (wt.lastCommit?.time) lines.push(`Last commit ${new Date(wt.lastCommit.time).toLocaleString()}: ${wt.lastCommit.subject}`);
  if (wt.created) lines.push(`Created ${new Date(wt.created).toLocaleString()}`);
  return lines.join('\n');
}

/**
 * The time a row shows: when it was created while the list is sorted by
 * that, else when it was last modified (its last commit for a worktree read
 * by an older main). The tooltip has all three. Null when there is none.
 */
export function wtTime(wt: Worktree, order: string | undefined): { title: string; text: string } | null {
  const byCreated = order === 'createdDesc' || order === 'createdAsc';
  const modified = wt.modified || wt.lastCommit?.time || null;
  const shown = byCreated ? wt.created : modified;
  if (!shown) return null;
  const title = timeLines(wt, modified);
  const text = formatDate(new Date(shown));
  return { title, text: byCreated ? `created ${text}` : text };
}

/** The title of the "N running" button: the sessions' names under a line saying what it opens. */
export function wtLiveTitle(live: readonly LiveSession[]): string {
  return `Open a session running here\n${live.map(wtSessionTitle).join('\n')}`;
}

/** A session's name, as the project lists show it. */
export function wtSessionTitle(session: LiveSession): string {
  return pageDeps.sessionTitle(session);
}

export function wtSessionActivity(session: LiveSession): string {
  return pageDeps.sessionActivity(session);
}

/** A session's line in the menu: what it is doing, if on screen, and its last message's time. */
export function wtSessionHint(session: LiveSession): string {
  const parts: string[] = [];
  const activity = WT_ACTIVITY_LABELS[wtSessionActivity(session)];
  if (activity) parts.push(activity);
  if (app.activeSessionId === session.sessionId) parts.push('current');
  const time = session.modified || session.created;
  if (time) parts.push(formatDate(new Date(time)));
  return parts.join(' · ');
}

/** A running session as a menu item (the click is the caller's: select `session`). */
export interface WtRunningItem {
  label: string;
  icon: string;
  hint: string;
  session: LiveSession;
}

/** The sessions running in a worktree as menu items, the ones that want you first. */
export function wtRunningSessionItems(live: readonly LiveSession[] | null | undefined): WtRunningItem[] {
  const rank = (session: LiveSession) => WT_ACTIVITY_ORDER.indexOf(wtSessionActivity(session));
  return [...(live || [])]
    .sort((a, b) => rank(a) - rank(b) || String(b.modified || '').localeCompare(String(a.modified || '')))
    .map((session) => ({
      label: wtSessionTitle(session),
      icon: maybe(pageDeps.cliIcon(session, 14)) ?? '',
      hint: wtSessionHint(session),
      session,
    }));
}

/** The status cell of a row, as data. */
export interface WtStatus {
  /** 'changed' (Changes), 'clean' (Clean) or null (unknown). */
  state: 'changed' | 'clean' | null;
  ahead: { text: string; title: string } | null;
  behind: { text: string; title: string } | null;
  time: { title: string; text: string } | null;
  /** Whether the checkout is on disk, so the cells above are shown. */
  present: boolean;
}

/** Whether a checkout holds changes; unknown stays unknown. */
function changeState(dirty: boolean | null | undefined): WtStatus['state'] {
  if (dirty === true) return 'changed';
  return dirty === false ? 'clean' : null;
}

export function wtStatus(wt: Worktree, order: string | undefined = 'default'): WtStatus {
  const present = !!wt.exists && !wt.bare;
  return {
    present,
    state: present ? changeState(wt.dirty) : null,
    ahead: present && wt.ahead ? { text: `↑${wt.ahead}`, title: `${wtPlural(wt.ahead, 'commit')} ahead of its upstream` } : null,
    behind: present && wt.behind ? { text: `↓${wt.behind}`, title: `${wtPlural(wt.behind, 'commit')} behind its upstream` } : null,
    time: present ? wtTime(wt, order) : null,
  };
}

/** The git-graph button of a row: lit when the list already knows of changes or unpushed commits. */
export function wtChangesButton(wt: Worktree): { className: string; title: string } {
  const notes: string[] = [];
  if (wt.dirty === true) notes.push('Uncommitted changes');
  else if (wt.dirty === false) notes.push('Nothing to commit');
  if (wt.ahead) notes.push(`${wtPlural(wt.ahead, 'commit')} not pushed`);
  const pending = wt.dirty === true || (wt.ahead || 0) > 0;
  const known = notes.length ? `\n${notes.join(' · ')}` : '';
  return {
    className: `ws-btn ws-btn--sm ws-btn--icon wt-changes-btn${pending ? ' has-pending' : ''}`,
    title: `Uncommitted files and unpushed commits${known}`,
  };
}

/** A row's tooltip: its path, and why it is locked. */
export function wtRowTitle(wt: Worktree): string {
  const locked = wt.locked && wt.lockReason ? `\nLocked: ${wt.lockReason}` : '';
  return `${wt.path}${locked}`;
}

export function wtSummaryText(repositories: readonly WorktreeRepo[] | null | undefined): string {
  const repos = (repositories || []).length;
  const count = (repositories || []).reduce((n, repo) => n + (repo.worktrees || []).length, 0);
  return `${repos} ${repos === 1 ? 'repository' : 'repositories'} · ${wtPlural(count, 'worktree')}`;
}

// --- The list ---

/** What the list reads of the machine; each defaults to what the page has now. */
export interface WtEnv {
  /** The home folder, from main with the first list; paths under it show as "~". */
  homeDir?: string;
  /** window.api.platform. */
  platform?: string;
  /** Whether the preload has getWorktreeChanges. */
  hasChangesApi?: boolean;
  /** Running sessions by worktree path; default: wtSessionsByWorktree. */
  live?: LiveByPath;
  /** Each repository's color by wtGroupKey; default: the project's folders' colors. */
  colors?: Record<string, string>;
}

export interface WtListRow {
  /** 'w0', 'w1'...: the key the row carries as data-wt. */
  key: string;
  wt: Worktree;
  live: LiveSession[];
}

export interface WtListGroup {
  repo: WorktreeRepo;
  /** Its place among the groups painted (data-repo). */
  index: number;
  closed: boolean;
  color: string | undefined;
  rows: WtListRow[];
}

export type WtListModel = { kind: 'no-repositories' } | { kind: 'no-match'; query: string | undefined } | { kind: 'filter-empty'; title: string; query: string | undefined } | { kind: 'groups'; order: string; groups: WtListGroup[] };

/** The model of an empty list: nothing matches the query, or the filter chosen keeps nothing. */
function emptyModel({ filter, query }: WorktreesState): WtListModel {
  const chosen = WT_FILTERS.find(([key]) => key === filter && key !== 'all');
  return chosen ? { kind: 'filter-empty', title: chosen[2], query } : { kind: 'no-match', query };
}

/** The color of each header: none with one repository shown. */
function headerColors(shown: readonly WorktreeRepo[], env: WtEnv, project: WorktreesProject | null | undefined, state: WorktreesState): Record<string, string> {
  return shown.length > 1 ? (env.colors ?? wtGroupColors(project, state)) : {};
}

/** What wtListHtml(project, state) paints, as data. */
export function wtListModel(project: WorktreesProject | null | undefined, state: WorktreesState, env: WtEnv = {}): WtListModel {
  const repositories = state.repositories || [];
  if (!repositories.length) return { kind: 'no-repositories' };
  const settings = state.settings || {};
  const collapsed = new Set(settings.collapsedGroups || []);
  const live = env.live ?? wtSessionsByWorktree(repositories);
  // Only the repositories the tabs show; with several, each header takes its color.
  const shown = wtShownGroups(state);
  const colors = headerColors(shown, env, project, state);
  const order = settings.sortOrder || 'default';
  const groups = wtVisibleRepositories(shown, state.query, order, { filter: state.filter, running: live });
  if (!groups.length) return emptyModel(state);
  let index = 0;
  return {
    kind: 'groups',
    order,
    groups: groups.map(({ repo, worktrees }, groupIndex) => ({
      repo,
      index: groupIndex,
      closed: collapsed.has(repo.id) && !state.query && (state.filter || 'all') === 'all',
      color: colors[wtGroupKey(repo)],
      rows: repo.error ? [] : worktrees.map((wt): WtListRow => ({ key: `w${index++}`, wt, live: live.get(wt.path) || [] })),
    })),
  };
}

/** The rows of a model by key, as legacy keeps them in state.rows (for the click handlers). */
export function wtListRows(model: WtListModel): Map<string, { repo: WorktreeRepo; wt: Worktree; live: LiveSession[] }> {
  const rows = new Map<string, { repo: WorktreeRepo; wt: Worktree; live: LiveSession[] }>();
  if (model.kind !== 'groups') return rows;
  for (const group of model.groups) for (const row of group.rows) rows.set(row.key, { repo: group.repo, wt: row.wt, live: row.live });
  return rows;
}
