// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every git worktree of the project's repositories as the desktop's Worktrees tab paints it: how each is named,
// filtered, sorted and marked. Git runs on the computer (worktrees.js); this only shapes what comes back.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { SortOrder, Worktree, WorktreeKind, WorktreeRepository } from './remote/dto-git';

type WorktreeFilter = 'all' | 'changes' | 'unpushed' | 'running' | 'attached' | 'unattached' | 'locked' | 'missing' | 'claude' | 'codex' | 'axiboard';

/** The order combo, as the desktop's. The main worktree stays first in every order. */
const SORT_ORDERS: readonly { key: SortOrder; label: string; short: string }[] = [
  { key: 'default', label: 'Git order', short: 'Git order' },
  { key: 'modifiedDesc', label: 'Last modified, newest first', short: 'Modified ↓' },
  { key: 'modifiedAsc', label: 'Last modified, oldest first', short: 'Modified ↑' },
  { key: 'createdDesc', label: 'Created, newest first', short: 'Created ↓' },
  { key: 'createdAsc', label: 'Created, oldest first', short: 'Created ↑' },
  { key: 'nameAsc', label: 'Name, A to Z', short: 'A to Z' },
  { key: 'nameDesc', label: 'Name, Z to A', short: 'Z to A' },
  { key: 'changesFirst', label: 'Uncommitted changes first', short: 'Changes first' },
];

/** Which worktrees to show, as the desktop's second combo; not saved. `empty` is what a list with none says. */
const FILTERS: readonly { key: WorktreeFilter; label: string; short: string; empty: string }[] = [
  { key: 'all', label: 'All worktrees', short: 'All', empty: 'No worktrees' },
  { key: 'changes', label: 'With uncommitted changes', short: 'Changes', empty: 'No worktree has uncommitted changes' },
  { key: 'unpushed', label: 'With unpushed commits', short: 'Unpushed', empty: 'No worktree has unpushed commits' },
  { key: 'running', label: 'With a running session', short: 'Running', empty: 'No session runs in a worktree' },
  { key: 'attached', label: 'Attached to the project', short: 'Attached', empty: 'No worktree is attached to the project' },
  { key: 'unattached', label: 'Not attached', short: 'Not attached', empty: 'Every worktree is attached to the project' },
  { key: 'locked', label: 'Locked', short: 'Locked', empty: 'No worktree is locked' },
  { key: 'missing', label: 'Folder missing', short: 'Missing', empty: 'No worktree folder is missing' },
  { key: 'claude', label: 'Made by Claude', short: 'Claude', empty: 'No worktree was made by Claude' },
  { key: 'codex', label: 'Made by Codex', short: 'Codex', empty: 'No worktree was made by Codex' },
  { key: 'axiboard', label: 'Made by this project', short: 'Project', empty: 'No worktree was made by this project' },
];

/** Badge text for where a worktree came from; the side-by-side default and anything else get none. */
const KIND_LABELS: Record<WorktreeKind, string> = { main: 'Main', axiboard: 'Project', claude: 'Claude', codex: 'Codex', classic: '', other: '' };

const KIND_HELP: Record<WorktreeKind, string> = {
  main: "The repository's main checkout",
  axiboard: 'A worktree of this Axiboard project',
  claude: 'Made by claude --worktree, in .claude/worktrees',
  codex: 'Made by Codex, in its worktrees folder',
  classic: 'Next to the repository, in <repo>.worktrees',
  other: 'A worktree somewhere else',
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function basename(p: string): string {
  const parts = (p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

function isPathInside(child: string, root: string): boolean {
  if (!child || !root) return false;
  if (child === root) return true;
  return child.startsWith(`${root}/`) || child.startsWith(`${root}\\`);
}

type Named = Pick<Worktree, 'path'> & Partial<Pick<Worktree, 'bare' | 'branch' | 'detached' | 'head'>>;

/** What a row is called: the branch, the short hash when detached, or the folder. */
function worktreeLabel(wt: Named): string {
  if (wt.bare) return 'bare repository';
  if (wt.branch) return wt.branch;
  if (wt.detached && wt.head) return wt.head.slice(0, 8);
  return basename(wt.path);
}

/** A path with the computer's home folder as "~". */
function shortPath(p: string, homeDir: string): string {
  const text = p || '';
  if (homeDir && isPathInside(text, homeDir)) return `~${text.slice(homeDir.length)}`;
  return text;
}

/**
 * Where a worktree sits, short: relative to the folder that holds its repository (app.worktrees/feat,
 * app/.claude/worktrees/fix), else with ~.
 */
function rowPath(wt: Pick<Worktree, 'path'>, repo: Pick<WorktreeRepository, 'mainPath'> | null, homeDir: string): string {
  const base = (repo?.mainPath ?? '').replace(/\.git$/i, '');
  const parent = base.split(/[\\/]/).slice(0, -1).join('/');
  if (parent && isPathInside(wt.path, parent) && wt.path !== parent) return wt.path.slice(parent.length + 1);
  return shortPath(wt.path, homeDir);
}

type Order = (a: Worktree, b: Worktree) => number;

const byName: Order = (a, b) => worktreeLabel(a).localeCompare(worktreeLabel(b), undefined, { numeric: true, sensitivity: 'base' });

/** Missing times sort last. */
function byTime(field: 'created' | 'modified', direction: number): Order {
  return (a, b) => {
    const x = a[field];
    const y = b[field];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return direction * (x - y);
  };
}

const ORDERS: Readonly<Record<SortOrder, Order | null>> = {
  default: null,
  nameAsc: byName,
  nameDesc: (a, b) => byName(b, a),
  createdDesc: byTime('created', -1),
  createdAsc: byTime('created', 1),
  modifiedDesc: byTime('modified', -1),
  modifiedAsc: byTime('modified', 1),
  changesFirst: (a, b) => Number(!!b.dirty) - Number(!!a.dirty) || byTime('modified', -1)(a, b),
};

/** The main worktree stays first; the rest follow the chosen order. */
function sortWorktrees(worktrees: readonly Worktree[], order: SortOrder): Worktree[] {
  const main = worktrees.filter((wt) => wt.isMain);
  const rest = worktrees.filter((wt) => !wt.isMain);
  const compare = ORDERS[order];
  if (compare) rest.sort(compare);
  return [...main, ...rest];
}

/** A worktree's path to the sessions running in it. */
type Running = ReadonlyMap<string, readonly unknown[]>;

const MATCHES: Readonly<Record<WorktreeFilter, (wt: Worktree, running: Running | null | undefined) => boolean>> = {
  all: () => true,
  changes: (wt) => !!wt.dirty,
  unpushed: (wt) => (wt.ahead || 0) > 0,
  running: (wt, running) => (running?.get(wt.path) || []).length > 0,
  attached: (wt) => wt.attached,
  unattached: (wt) => !wt.attached,
  locked: (wt) => wt.locked,
  missing: (wt) => !wt.exists,
  claude: (wt) => wt.kind === 'claude',
  codex: (wt) => wt.kind === 'codex',
  axiboard: (wt) => wt.kind === 'axiboard',
};

/** Whether the filter keeps `wt`. */
function filterMatches(wt: Worktree, filter: WorktreeFilter, running?: Running | null): boolean {
  return MATCHES[filter](wt, running);
}

/**
 * The time a row shows: when it was created while sorted by that, else when it was last modified (its last commit
 * from an older desktop).
 */
function worktreeTime(wt: Worktree, order: SortOrder): { time: number; created: boolean } | null {
  if (order === 'createdDesc' || order === 'createdAsc') return wt.created ? { time: wt.created, created: true } : null;
  const time = wt.modified || wt.lastCommit?.time || null;
  return time ? { time, created: false } : null;
}

function worktreeMatches(wt: Worktree, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const values = [wt.branch, wt.path, wt.head, KIND_LABELS[wt.kind], wt.lockReason, wt.locked ? 'locked' : '', wt.exists ? '' : 'missing'];
  return values.some((value) => (value || '').toLowerCase().includes(q));
}

type Shown = { query: string; order: SortOrder; filter?: WorktreeFilter; running?: Running | null };
/** A repository's worktrees: none when the desktop could not list them. */
function worktreesOf(repo: { worktrees?: Worktree[] }): readonly Worktree[] {
  return repo.worktrees ?? [];
}

type RepoRows = { repo: WorktreeRepository; worktrees: Worktree[] };

function repoRows(repo: WorktreeRepository, q: string, { order, filter = 'all', running }: Shown): RepoRows {
  const repoMatches = !!q && (repo.name.toLowerCase().includes(q) || repo.mainPath.toLowerCase().includes(q));
  const worktrees = worktreesOf(repo).filter((wt) => (!q || repoMatches || worktreeMatches(wt, q)) && filterMatches(wt, filter, running));
  return { repo, worktrees: sortWorktrees(worktrees, order) };
}

/**
 * The repositories to show, each with its worktrees filtered and sorted. A query that names a repository keeps all
 * its worktrees the filter keeps; a repository with nothing left is hidden while filtering.
 */
function visibleRepositories(repositories: readonly WorktreeRepository[], shown: Shown): RepoRows[] {
  const q = (shown.query || '').trim().toLowerCase();
  const filtering = (shown.filter ?? 'all') !== 'all';
  return repositories.map((repo) => repoRows(repo, q, shown)).filter((group) => group.worktrees.length > 0 || (!filtering && (!q || group.repo.name.toLowerCase().includes(q))));
}

/** "2 repositories · 5 worktrees". */
function summaryText(repositories: readonly WorktreeRepository[] | null | undefined): string {
  const repos = (repositories || []).length;
  const count = (repositories || []).reduce((n, repo) => n + worktreesOf(repo).length, 0);
  return `${repos} ${repos === 1 ? 'repository' : 'repositories'} · ${plural(count, 'worktree')}`;
}

type Badge = { label: string; tone: 'kind' | 'project' | 'plain' | 'locked' | 'missing'; help: string };

function kindBadges(wt: Worktree): Badge[] {
  const badges: Badge[] = [];
  const kind = KIND_LABELS[wt.kind];
  if (kind) badges.push({ label: kind, tone: wt.kind === 'axiboard' ? 'project' : 'kind', help: KIND_HELP[wt.kind] });
  if (wt.attached && wt.kind !== 'axiboard') badges.push({ label: 'In project', tone: 'project', help: 'Attached to this project' });
  return badges;
}

/** The badges after a row's name, in the desktop's order. */
function worktreeBadges(wt: Worktree): Badge[] {
  const badges = kindBadges(wt);
  if (wt.detached) badges.push({ label: 'Detached', tone: 'plain', help: 'No branch checked out' });
  if (wt.locked) badges.push({ label: 'Locked', tone: 'locked', help: wt.lockReason ? `Locked: ${wt.lockReason}` : 'Locked' });
  if (!wt.exists) badges.push({ label: 'Missing', tone: 'missing', help: wt.prunableReason || 'The folder is gone' });
  return badges;
}

/** One pattern per line, as the settings show them. */
function patternsText(list: readonly string[] | null | undefined): string {
  return (list || []).join('\n');
}

/** Lines of patterns back to the list set-worktree-settings takes. */
function patternsList(text: string): string[] {
  const lines = (text || '').split('\n').map((line) => line.trim());
  return [...new Set(lines.filter(Boolean))];
}

/** Collapse or open a repository's group: the new list for collapsedGroups. */
function toggleGroup(collapsed: readonly string[] | null | undefined, repoId: string): string[] {
  const list = collapsed || [];
  return list.includes(repoId) ? list.filter((id) => id !== repoId) : [...list, repoId];
}

/** A worktree of the listing by its path (git's, or the one the project stored), with its repository. */
function findWorktree(repositories: readonly WorktreeRepository[] | null | undefined, path: string | null | undefined): { repo: WorktreeRepository; wt: Worktree } | null {
  if (!path) return null;
  for (const repo of repositories || []) {
    const wt = worktreesOf(repo).find((item) => item.path === path || item.attachedPath === path);
    if (wt) return { repo, wt };
  }
  return null;
}

/** The project folder a worktree is attached as, matched by git's path or the one the project stored. */
function folderFor<F extends { path: string }>(folders: readonly F[], wt: Pick<Worktree, 'path' | 'attachedPath'>): F | null {
  return folders.find((f) => f.path === wt.path || (!!wt.attachedPath && f.path === wt.attachedPath)) || null;
}

export type { WorktreeFilter, Badge, Running };

export { worktreesOf, SORT_ORDERS, FILTERS, KIND_LABELS, KIND_HELP, plural, basename, isPathInside, worktreeLabel, shortPath, rowPath, sortWorktrees, filterMatches, worktreeTime, worktreeMatches, visibleRepositories, summaryText, worktreeBadges, patternsText, patternsList, toggleGroup, findWorktree, folderFor };
