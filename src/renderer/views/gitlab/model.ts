// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's data: what main answers about a folder (src/main/gitlab/status.ts), and what a project keeps of
// it while the app runs: the repositories, the one shown, its status and the view picked.
import type { GitlabRepository } from './page-deps';

/** The views of the tab, in the order of its bar. */
export const GITLAB_VIEWS = ['mrs', 'issues', 'pipelines'] as const;
export type GitlabView = (typeof GITLAB_VIEWS)[number];
export const GITLAB_LABELS: Record<GitlabView, string> = { mrs: 'Merge Requests', issues: 'Issues', pipelines: 'Pipelines' };

export interface GitlabTarget {
  remote: string;
  host: string;
  path: string;
  remotes: { name: string; host: string; slug: string }[];
}

export interface HostLogin {
  host: string;
  signedIn: boolean;
  tokenSource: string | null;
  error: string | null;
}

/** What main's projectStatus answers, as the tab reads it. */
export type GitlabStatus =
  | { state: 'ready'; target: GitlabTarget; hosts: HostLogin[] }
  | { state: 'glab-missing'; error: string }
  | { state: 'no-project'; error: string; otherHosts: string[]; hosts: HostLogin[] }
  | { state: 'signed-out'; target: GitlabTarget; hosts: HostLogin[]; error: string }
  | { state: 'failed'; error: string; code: string };

/** One repository's status, and whether it is being read. */
export interface RepoStatus {
  status: GitlabStatus | null;
  loading: boolean;
  /** The remote the user picked among the project's GitLab remotes, or null for the default one. */
  remote: string | null;
}

export interface GitlabTabState {
  view: GitlabView;
  repositories: GitlabRepository[] | null;
  selectedRepo: string | null;
  repos: Map<string, RepoStatus>;
}

const states = new Map<string, GitlabTabState>();
const remotesKey = (projectId: string): string => `axiboard.gitlab.remotes.${projectId}`;

/** The remote the user picked for a folder of the project, or null. */
export function savedRemote(projectId: string, path: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(remotesKey(projectId)) || '{}') as Record<string, unknown>;
    return typeof saved[path] === 'string' ? saved[path] : null;
  } catch { return null; }
}

/** Keep the remote picked for a folder of the project. */
export function saveRemote(projectId: string, path: string, remote: string): void {
  try {
    const saved = JSON.parse(localStorage.getItem(remotesKey(projectId)) || '{}') as Record<string, unknown>;
    saved[path] = remote;
    localStorage.setItem(remotesKey(projectId), JSON.stringify(saved));
  } catch { /* storage refused */ }
}

/** A project's state, made when it is first asked for. */
export function gitlabTabState(projectId: string): GitlabTabState {
  let state = states.get(projectId);
  if (!state) {
    state = { view: 'mrs', repositories: null, selectedRepo: null, repos: new Map() };
    states.set(projectId, state);
  }
  return state;
}

/** Forget what every project kept (tests). */
export function resetGitlabTabStates(): void {
  states.clear();
}

export const isGitlabView = (value: unknown): value is GitlabView => (GITLAB_VIEWS as readonly unknown[]).includes(value);
