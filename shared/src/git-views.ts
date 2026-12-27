// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-views.ts — the views of a project's Git tab and which of them a repository has.
//
// History and Worktrees are git's own and every repository has them. The others read the service the repository is
// on, and their names say which: GH for GitHub (through gh), GLab for GitLab (through glab). A repository with
// remotes on both has both groups, one on neither has none.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
export type GitViewId = 'history' | 'worktrees' | 'pulls' | 'issues' | 'actions' | 'gitlab-mrs' | 'gitlab-issues' | 'gitlab-pipelines';
export type Forge = 'github' | 'gitlab';
/** The services a repository has a remote on. */
export type Forges = { github: boolean; gitlab: boolean };

const GIT_VIEW_LABELS: Readonly<Record<GitViewId, string>> = {
  history: 'History',
  worktrees: 'Worktrees',
  pulls: 'GH Pull Requests',
  issues: 'GH Issues',
  actions: 'GH Actions',
  'gitlab-mrs': 'GLab Merge Requests',
  'gitlab-issues': 'GLab Issues',
  'gitlab-pipelines': 'GLab Pipelines',
};

const OWN_VIEWS: readonly GitViewId[] = ['history', 'worktrees'];
// In step: a view of one service and the same one of the other have the same place.
const FORGE_VIEWS: Readonly<Record<Forge, readonly GitViewId[]>> = {
  github: ['pulls', 'issues', 'actions'],
  gitlab: ['gitlab-mrs', 'gitlab-issues', 'gitlab-pipelines'],
};

const isGitView = (value: unknown): value is GitViewId => typeof value === 'string' && Object.hasOwn(GIT_VIEW_LABELS, value);

/** The service a view reads, or null for git's own views. */
function forgeOfGitView(view: GitViewId): Forge | null {
  if (FORGE_VIEWS.github.includes(view)) return 'github';
  return FORGE_VIEWS.gitlab.includes(view) ? 'gitlab' : null;
}

/**
 * The views of a repository, in the order of the bar. While its services are not known yet (`forges` null), the ones
 * of the service `open` reads stay, so the open view keeps its tab.
 */
function gitViewsFor(forges: Forges | null, open: GitViewId = 'history'): GitViewId[] {
  const known = forges ?? { github: forgeOfGitView(open) === 'github', gitlab: forgeOfGitView(open) === 'gitlab' };
  return [...OWN_VIEWS, ...(known.github ? FORGE_VIEWS.github : []), ...(known.gitlab ? FORGE_VIEWS.gitlab : [])];
}

/**
 * The view to show of a repository when `view` was open on another: the same one when it has it, else the one in its
 * place on the other service (GH Issues and GLab Issues), else History.
 */
function gitViewFor(view: GitViewId, forges: Forges | null): GitViewId {
  const views = gitViewsFor(forges, view);
  if (views.includes(view)) return view;
  const [own, other] = forgeOfGitView(view) === 'github' ? [FORGE_VIEWS.github, FORGE_VIEWS.gitlab] : [FORGE_VIEWS.gitlab, FORGE_VIEWS.github];
  const place = own.indexOf(view);
  return views.find((id) => other.indexOf(id) === place) ?? 'history';
}

/**
 * Why a repository has no view of GitHub or GitLab, for the line beside the bar. A server of one's own whose name does
 * not say what it is becomes GitLab's once glab is signed in to it: `command` does it.
 */
function noForgeText(otherHosts: readonly string[]): { text: string; command: string | null } {
  if (!otherHosts.length) return { text: 'No GitHub or GitLab remote', command: null };
  return {
    text: `${otherHosts.join(', ')}: not a server known as GitHub or GitLab. If it is GitLab, run`,
    command: `glab auth login --hostname ${otherHosts[0]}`,
  };
}

export { GIT_VIEW_LABELS, isGitView, forgeOfGitView, gitViewsFor, gitViewFor, noForgeText };
