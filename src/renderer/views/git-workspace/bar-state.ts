// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the top of a project's Git tab is drawn from: the row of repositories, and the services each one is on, which
// decide the views under it (shared/src/git-views.ts).
//
// Each view keeps its own list of repositories and its own rules for choosing among them (History and Worktrees show
// several, Worktrees lists repositories inside a folder too). So the view on screen gives its row here
// (WorkspaceRepoTabs) and the shell (GitWorkspaceParts) draws it above the views. The last row stays until the next
// view gives its own, so nothing moves while a view reads.
import { gitViewFor, gitViewsFor } from '../../../../shared/src/git-views';
import type { GitViewId } from '../../../../shared/src/git-views';
import type { RepoForges } from '../../../../shared/src/remote/dto-issues';
import { splitVcsId } from '../../../../shared/src/vcs-id';
import type { RepoSelection, RepoTabRepo, RepoTabsProps } from '../../ui/RepoTabs';

/** The services are read again when the tab is drawn after this long: the remotes are git's, and cheap to read. */
export const FORGES_STALE_MS = 30_000;
/** While glab has not said which of the other hosts are GitLab servers, they are read again after this. */
const ASK_AGAIN_MS = 2000;

interface GitBar {
  view: GitViewId;
  /** The repositories the view has been given, as it keeps them: what the row shows until the view gives its own. */
  handed: () => RepoSelection;
  row: RepoTabsProps | null;
  /** The view `row` came from. */
  rowView: GitViewId | null;
  /** The view shown has no place in the repository it now shows: go to `view`, on `repoPath`. */
  onMove: (view: GitViewId, repoPath: string) => void;
}

interface ProjectForges {
  list: RepoForges[] | null;
  /** glab is still being asked: a repository on neither service may be on GitLab. */
  isAsking: boolean;
  readAt: number;
  reading: boolean;
}

const NO_REPOSITORY: RepoForges = { path: '', github: false, gitlab: false, otherHosts: [] };

const bars = new Map<string, GitBar>();
const forges = new Map<string, ProjectForges>();
const listeners = new Set<() => void>();
let version = 0;

export const gitBarVersion = (): number => version;

export function subscribeGitBar(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function changed(): void {
  version++;
  for (const listener of [...listeners]) listener();
}

/** Forget every project's bar (tests). */
export function resetGitBars(): void {
  bars.clear();
  forges.clear();
}

/** The services of a repository; the project's first one's for a path main did not list (a repository inside a folder), null while they are not known. */
export function forgesOfRepo(projectId: string, path: string | null | undefined): RepoForges | null {
  const { list, isAsking } = forges.get(projectId) ?? {};
  if (!list) return null;
  const found = list.find((repo) => repo.path === path) ?? list.at(0) ?? NO_REPOSITORY;
  return isAsking && !found.github && !found.gitlab && found.otherHosts.length ? null : found;
}

/** The repositories shown now: the view's own, or the ones handed to it while it reads. */
function shownSelection(bar: GitBar): Partial<RepoSelection> {
  const handed = bar.handed();
  if (bar.rowView !== bar.view && handed.primary) return handed;
  return bar.row?.selection ?? handed;
}

/** Moves on from a view that the repository it shows does not have (a list of its own chose another, the remotes changed). */
function settle(projectId: string): void {
  const bar = bars.get(projectId);
  if (!bar || bar.rowView !== bar.view) return;
  const primary = bar.row?.selection?.primary;
  if (!primary) return;
  const view = gitViewFor(bar.view, forgesOfRepo(projectId, primary));
  if (view !== bar.view) bar.onMove(view, primary);
}

/** The Git tab shows `view`: from now on only its row is taken. */
export function openGitBar(projectId: string, opened: Pick<GitBar, 'view' | 'handed' | 'onMove'>): void {
  const kept = bars.get(projectId);
  bars.set(projectId, { row: kept?.row ?? null, rowView: kept?.rowView ?? null, ...opened });
}

/** Whether the project's Git tab draws the row itself; a view drawn on its own draws its row in place. */
export const hasGitBar = (projectId: string): boolean => bars.has(projectId);

/** What of a row shows: the same again needs no new draw (a view draws itself far more often than its row changes). */
const looks = (row: RepoTabsProps | null): string => JSON.stringify(row && [row.multi, row.colors, row.selection, (row.repos ?? []).map((repo) => [repo.path, repo.label, repo.title, repo.colorKey])]);

/** The row of `view`, when it is the one on screen. It may come while React draws the view, so what it moves waits. */
export function publishRepoRow(projectId: string, view: GitViewId, row: RepoTabsProps): void {
  const bar = bars.get(projectId);
  if (bar?.view !== view) return;
  const same = bar.rowView === view && looks(bar.row) === looks(row);
  bar.row = row;
  bar.rowView = view;
  if (same) return;
  changed();
  queueMicrotask(() => settle(projectId));
}

/**
 * The row as `view` gave it last, for a click on it: its handlers are those of the latest draw of the view, which the
 * shell does not draw again for. Null while the row shown is another view's.
 */
export function rowOfView(projectId: string, view: GitViewId): RepoTabsProps | null {
  const bar = bars.get(projectId);
  return bar?.rowView === view ? bar.row : null;
}

async function askForges(projectId: string, fresh: boolean): Promise<Pick<ProjectForges, 'list' | 'isAsking'> | null> {
  try {
    const answer = await window.api.getProjectForges(projectId, fresh ? { fresh } : {});
    return Array.isArray(answer?.repositories) ? { list: answer.repositories, isAsking: answer.isAsking === true } : null;
  } catch {
    return null;
  }
}

/** Reads which services the project's repositories are on. A read that fails leaves what was known. */
export async function readForges(projectId: string, { fresh = false }: { fresh?: boolean } = {}): Promise<void> {
  const known = forges.get(projectId) ?? { list: null, isAsking: false, readAt: 0, reading: false };
  forges.set(projectId, known);
  if (known.reading) return;
  known.reading = true;
  if (fresh) changed();
  Object.assign(known, (await askForges(projectId, fresh)) ?? { isAsking: false }, { reading: false, readAt: Date.now() });
  if (known.isAsking)
    setTimeout(() => {
      void readForges(projectId);
    }, ASK_AGAIN_MS);
  changed();
  settle(projectId);
}

/** The same, unless it was read a moment ago. */
export function refreshForges(projectId: string): void {
  // Mercurial repositories are on neither service: nothing to read.
  if (splitVcsId(projectId).vcs === 'hg') return;
  const known = forges.get(projectId);
  if (!known || Date.now() - known.readAt >= FORGES_STALE_MS) void readForges(projectId);
}

/** What the shell draws. */
export interface GitBarModel {
  row: RepoTabsProps | null;
  views: GitViewId[];
  /** The repository shown is on neither service: the hosts its remotes are on. Null when it is on one, or not known. */
  unknownHosts: string[] | null;
  reading: boolean;
}

/** The hosts of a repository that is on neither service, or null. A project with no repository has nothing to say. */
function hostsOfNeither(on: RepoForges | null): string[] | null {
  return on?.path && !on.github && !on.gitlab ? on.otherHosts : null;
}

/** Worktrees lists the repositories by name: in the row they stay where the other views have them, the ones inside a folder last. */
function inProjectOrder(projectId: string, repos: readonly RepoTabRepo[]): RepoTabRepo[] {
  const paths = (forges.get(projectId)?.list ?? []).map((repo) => repo.path);
  const place = (repo: RepoTabRepo): number => {
    const at = paths.indexOf(repo.path);
    return at < 0 ? paths.length : at;
  };
  return [...repos].sort((a, b) => place(a) - place(b));
}

/** The row to draw, on the repositories shown now. */
function rowOf(projectId: string): { row: RepoTabsProps | null; primary: string | null } {
  const bar = bars.get(projectId);
  if (!bar) return { row: null, primary: null };
  const selection = shownSelection(bar);
  const primary = selection.primary ?? null;
  if (!bar.row) return { row: null, primary };
  const repos = bar.row.repos ?? [];
  return { row: { ...bar.row, selection, repos: bar.rowView === 'worktrees' ? inProjectOrder(projectId, repos) : repos }, primary };
}

export function gitBarModel(projectId: string, view: GitViewId): GitBarModel {
  const { primary, row } = rowOf(projectId);
  const on = forgesOfRepo(projectId, primary);
  return { row, views: gitViewsFor(on, view), unknownHosts: hostsOfNeither(on), reading: !!forges.get(projectId)?.reading };
}
