// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { GIT_VIEW_LABELS, gitViewFor, gitViewsFor, isGitView, type Forges, type GitViewId } from '@axiboard/shared/git-views';

import type { VcsTabs } from '@/git/vcs';
import { parseGitlabView } from '@/gitlab/model';

/** `workboard` is the computer's only: it is not in PROJECT_TABS, so nothing here shows it yet. */
export type ProjectTab = 'overview' | 'session' | 'workboard' | 'plan' | 'todos' | 'files' | 'git' | 'hg' | 'queue' | 'factory' | 'activity' | 'knowledge' | 'env' | 'settings';

/**
 * The project page's tabs, in the desktop's order. Sessions shows the session
 * opened in the project (its chat or terminal) or the cards of all its
 * sessions, and is there while one runs or once one was opened.
 */
export const PROJECT_TABS: readonly { key: ProjectTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'session', label: 'Sessions' },
  { key: 'plan', label: 'Plan' },
  { key: 'todos', label: 'Todos' },
  { key: 'files', label: 'Files' },
  { key: 'git', label: 'Git' },
  // The project's Mercurial repositories, when it has one (git/vcs.ts): the Git tab's history and changes.
  { key: 'hg', label: 'Mercurial' },
  // The merge queue: the commits the sessions sent, their checks and what landed, when the computer offers it.
  { key: 'queue', label: 'Queue' },
  // Plan items, todos and issues taken to a pull request by the computer's software factory, when it offers it.
  { key: 'factory', label: 'Factory' },
  // What the agents did in the project, with its tokens, cost and signals, when the computer offers it and the project shows it.
  { key: 'activity', label: 'Activity' },
  // The code graph of the attached folders (codebase-memory-mcp), when the computer offers it.
  { key: 'knowledge', label: 'Node Knowledge' },
  // The local.sh of the project folder and of each attached folder, when the computer offers it.
  { key: 'env', label: 'Preload' },
  { key: 'settings', label: 'Settings' },
];

/** Whether the project has what `key` reads: the Git and Mercurial tabs need a repository of theirs, the others nothing. */
export const vcsTabShown = (key: ProjectTab, vcs: VcsTabs): boolean => (key !== 'git' && key !== 'hg') || vcs[key];

/** Git's and Mercurial's tabs stand in for each other, as on the desktop: a project remembered on one it no longer has opens the other. */
const OTHER_VCS: Partial<Record<ProjectTab, ProjectTab>> = { git: 'hg', hg: 'git' };

/**
 * The tab the page shows: the one asked for, or, when the bar does not have it, the other of Git and Mercurial, or
 * Overview (the computer went, and with it the Factory tab).
 */
export function shownTab(tabs: readonly { key: ProjectTab }[], asked: ProjectTab): ProjectTab {
  const has = (tab: ProjectTab | undefined) => tabs.some(({ key }) => key === tab);
  if (has(asked)) return asked;
  const other = OTHER_VCS[asked];
  return other && has(other) ? other : 'overview';
}

/**
 * The notes after the Plan and Todos tabs, as on the desktop: the phases done
 * of all (`3/7`) and the number of open todos. Nothing for a tab with nothing
 * to count, or while the plan is not there.
 */
export function planTabMeta(data: { error?: string; plan: { done: number; total: number }; todos: { done: boolean }[] } | undefined): Partial<Record<ProjectTab, string>> | undefined {
  if (!data || data.error) return undefined;
  const meta: Partial<Record<ProjectTab, string>> = {};
  if (data.plan.total) meta.plan = `${data.plan.done}/${data.plan.total}`;
  const open = data.todos.filter((t) => !t.done).length;
  if (open) meta.todos = String(open);
  return Object.keys(meta).length ? meta : undefined;
}

/** How far a sideways swipe on the project page must go to change tab, in dp; or how far at least, when fast. */
export const SWIPE_DISTANCE = 64;
export const SWIPE_MIN_DISTANCE = 28;
/** Fast enough (dp/s) for a short swipe to count. */
export const SWIPE_VELOCITY = 600;

/**
 * The tab a sideways swipe on the project page goes to: the next one for a
 * swipe to the left, the one before for a swipe to the right, as the tabs sit
 * in the bar. Null when it was short and slow, more up or down than sideways,
 * or there is no tab that way (no wrapping around).
 */
export function swipeTab(tabs: readonly { key: ProjectTab }[], active: ProjectTab, { dx, dy, vx }: { dx: number; dy: number; vx: number }): ProjectTab | null {
  const distance = Math.abs(dx);
  const far = distance >= SWIPE_DISTANCE || (distance >= SWIPE_MIN_DISTANCE && Math.abs(vx) >= SWIPE_VELOCITY);
  if (!far || distance < Math.abs(dy) * 1.5) return null;
  const index = tabs.findIndex((tab) => tab.key === active);
  if (index < 0) return null;
  return tabs[index + (dx < 0 ? 1 : -1)]?.key ?? null;
}

/**
 * The Git tab's views, the desktop's (shared/git-views.ts): History and Worktrees, then those of the service the shown
 * repository is on, GitHub's (GH Pull Requests, GH Issues, GH Actions), GitLab's (GLab Merge Requests, GLab Issues, GLab
 * Pipelines), or both. History is first, and the one a project opens on; the working tree's changes are its
 * "Uncommitted Changes" row.
 */
export type GitView = GitViewId;

/** The views the Git tab shows for a repository. `forges` null: not known yet. A desktop that cannot give GitHub's issues to a phone has no view of them. */
export function gitViews(forges: Forges | null, open: GitView, issues: boolean): { key: GitView; label: string }[] {
  return gitViewsFor(forges, open)
    .filter((key) => key !== 'issues' || issues)
    .map((key) => ({ key, label: GIT_VIEW_LABELS[key] }));
}

/** The view shown of a repository: the one open, or the one in its place on the service the repository is on, or History. */
export function gitViewOn(open: GitView, forges: Forges | null, issues: boolean): GitView {
  const view = gitViewFor(open, forges);
  return view === 'issues' && !issues ? 'history' : view;
}

/** Tabs that became views of the Git tab, for links made before. */
const MOVED_TO_GIT: Record<string, GitView> = { gitgraph: 'history', worktrees: 'worktrees' };

/** Views that no longer exist, in the saved state of a project or a window opened before: where they went. */
const MERGED_VIEWS: Record<string, GitView> = { changes: 'history' };

/** A tab from a route param: anything unknown (missing, a list, a stale link) opens Overview. */
export function parseTab(value: unknown): ProjectTab {
  if (typeof value === 'string' && MOVED_TO_GIT[value]) return 'git';
  return PROJECT_TABS.find((tab) => tab.key === value)?.key ?? 'overview';
}

/**
 * The Git view a route param or saved state asks for, if it names one (or one of the old tabs or views): else null.
 * GitLab was one view with a bar of its own: `gitlabView` is what that bar showed.
 */
export function parseGitView(value: unknown, gitlabView?: unknown): GitView | null {
  if (typeof value !== 'string') return null;
  if (value === 'gitlab') return `gitlab-${parseGitlabView(gitlabView)}`;
  return isGitView(value) ? value : (MOVED_TO_GIT[value] ?? MERGED_VIEWS[value] ?? null);
}

/** How the Sessions tab shows the project's sessions: one session, or the cards of all of them (the desktop's Split and Cards). */
export type SessionsMode = 'session' | 'cards';

/** Whether the project page has its Sessions tab. Cards once opened keep it, so it stays while their last session stops. */
export function hasSessionsTab({ sessionId, running, mode }: { sessionId: string | null; running: boolean; mode: SessionsMode | undefined }): boolean {
  return !!sessionId || running || mode === 'cards';
}

/** What the Sessions tab shows: the cards when asked for, or when no session was opened here yet. */
export function sessionsModeFor(sessionId: string | null, mode: SessionsMode | undefined): SessionsMode {
  return mode === 'cards' || !sessionId ? 'cards' : 'session';
}

/** What the Session tab shows of its session: the conversation or the live terminal. */
export type SessionView = 'chat' | 'terminal';

export function parseSessionView(value: unknown): SessionView | undefined {
  return value === 'chat' || value === 'terminal' ? value : undefined;
}

/**
 * The Node Knowledge tab's views, as on the desktop but the Lens: CBM's own
 * web page stays on the computer (it has no login).
 */
export type KnowledgeView = 'overview' | 'search' | 'trace' | 'impact' | 'query' | 'adr' | 'coverage' | 'compare' | 'settings';

export const KNOWLEDGE_VIEWS: readonly { key: KnowledgeView; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'search', label: 'Search' },
  { key: 'trace', label: 'Trace' },
  { key: 'impact', label: 'Impact' },
  { key: 'query', label: 'Query' },
  { key: 'adr', label: 'ADR' },
  { key: 'coverage', label: 'Coverage' },
  { key: 'compare', label: 'Compare' },
  { key: 'settings', label: 'Settings' },
];

export function parseKnowledgeView(value: unknown): KnowledgeView {
  return KNOWLEDGE_VIEWS.find((view) => view.key === value)?.key ?? 'overview';
}

/** Each tab and Git view keeps its own scroll offset. */
export type ScrollKey = ProjectTab | GitView;
