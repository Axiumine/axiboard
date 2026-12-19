// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's reading and its place: the project's repositories, the shown one's status, the view picked.
// The React view (GitlabTab.tsx) draws what it holds; each view of the tab (merge requests, issues, pipelines)
// keeps its own data in its own folder.
import type { GitlabStatus, GitlabView, RepoStatus } from './model';
import { gitlabTabState, saveRemote, savedRemote } from './model';
import type { GitlabTabState } from './model';
import { pageDeps } from './page-deps';
import type { GitlabProject, GitlabRepository } from './page-deps';

/** Showing the tab again reads the status once it is older than this, or when it was not ready. */
export const STATUS_STALE_MS = 60_000;

const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every(path => b.includes(path));

/** The status main gives, or a failure when the call itself fails. */
async function readStatus(project: GitlabProject, path: string, remote: string | null): Promise<GitlabStatus> {
  try {
    return await window.api.getGitlabStatus(project.id, path, remote ? { remote } : {}) as GitlabStatus;
  } catch (err) {
    return { state: 'failed', error: (err as Error).message || 'The GitLab status could not be read.', code: 'glab-failed' };
  }
}

export class GitlabController {
  readonly state: GitlabTabState;
  readonly project: GitlabProject;
  /** False until the repositories are read. */
  ready = false;
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private readonly readAt = new Map<string, number>();

  constructor(project: GitlabProject) {
    this.project = project;
    this.state = gitlabTabState(project.id);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = (): number => this.version;

  bump(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  selectedRepo(): GitlabRepository | null {
    const repos = this.state.repositories || [];
    return repos.find(repo => repo.path === this.state.selectedRepo) || repos[0] || null;
  }

  /** What a repository keeps of its status, made when it is first asked for. */
  repoStatus(path: string): RepoStatus {
    let data = this.state.repos.get(path);
    if (!data) {
      data = { status: null, loading: false, remote: savedRemote(this.project.id, path) };
      this.state.repos.set(path, data);
    }
    return data;
  }

  /** Read what the view needs when it comes on screen. */
  async open(): Promise<void> {
    const known = this.state.repositories;
    if (!known || !sameSet(known.map(repo => repo.path), pageDeps.repoPaths(this.project))) {
      await pageDeps.loadRepositories(this.project, this.state);
    }
    this.ready = true;
    this.bump();
    await this.loadShown();
  }

  /** The shown repository's status, unless it is being read or is fresh and ready. */
  async loadShown(): Promise<void> {
    const repo = this.selectedRepo();
    if (!repo || repo.git === false) return;
    const data = this.repoStatus(repo.path);
    const fresh = data.status?.state === 'ready' && Date.now() - (this.readAt.get(repo.path) ?? 0) < STATUS_STALE_MS;
    if (data.loading || fresh) return;
    await this.load(repo.path);
  }

  async load(path: string): Promise<void> {
    const data = this.repoStatus(path);
    data.loading = true;
    this.bump();
    data.status = await readStatus(this.project, path, data.remote);
    data.loading = false;
    this.readAt.set(path, Date.now());
    this.bump();
  }

  pickRepo(path: string): void {
    this.state.selectedRepo = path;
    this.bump();
    void this.loadShown();
  }

  /** Use another of the project's GitLab remotes for a folder, and read it again. */
  pickRemote(path: string, remote: string): void {
    this.repoStatus(path).remote = remote;
    saveRemote(this.project.id, path, remote);
    void this.load(path);
  }

  pickView(view: GitlabView): void {
    this.state.view = view;
    this.bump();
  }
}
