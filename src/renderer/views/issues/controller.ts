// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's reading and its place: the project's repositories, the shown one's query and page
// of issues, which page is open (the list, an issue, the new issue), and the sessions filed under its issues.
// The React view (IssuesTab.tsx) draws what it holds; an issue's own page and its changes are in
// issue-controller.ts.
import { DEFAULT_QUERY } from '../../../../shared/src/issue-query';
import { ask, withRemote } from './api';
import { loadIssue, openNewIssue } from './issue-controller';
import type { IssueDetail, IssuesAnswer, IssuesRepoData, IssuesTabState, Notice, Page } from './model';
import { issueDetail, issuesRepoData, issuesTabState } from './model';
import { pageDeps } from './page-deps';
import type { IssueLink, IssuesProject, IssuesRepository } from './page-deps';
import { readRepositories } from './read-repositories';
import { showWantedIssue, wantedIssues } from './wanted-issue';
import { fieldsOf, isList, isRecord } from '../../../common/unknown-values';

/** Showing the view again reads the list once it is older than this. */
export const ISSUES_STALE_MS = 60_000;

const isLinks = (value: unknown): value is IssueLink[] => isList(value) && value.every(isRecord);

async function readLinks(projectId: string): Promise<IssueLink[]> {
  try {
    const links = fieldsOf(await window.api.getProjectPlan(projectId)).links;
    return isLinks(links) ? links : [];
  } catch {
    return [];
  }
}

const countsOf = (answer: IssuesAnswer) => ({
  nameWithOwner: answer.nameWithOwner || '',
  totalCount: answer.totalCount || 0,
  openCount: answer.openCount || 0,
  closedCount: answer.closedCount || 0,
  hasNextPage: !!answer.hasNextPage,
  endCursor: answer.endCursor || null,
});

function applyAnswer(data: IssuesRepoData, answer: IssuesAnswer, more: boolean): void {
  data.remotes = answer.remotes || data.remotes;
  if (!answer.ok) {
    data.error = answer.error || 'Could not read the issues.';
    return;
  }
  // From here on the changes name it too: what is written is for this one, also when another is chosen meanwhile.
  data.remote ??= answer.remote ?? null;
  const known = new Set(more ? data.items.map((issue) => issue.number) : []);
  const added = (answer.items || []).filter((issue) => !known.has(issue.number));
  data.items = more ? [...data.items, ...added] : added;
  data.repoId = answer.repoId || data.repoId;
  Object.assign(data, countsOf(answer), { error: null, loadedAt: Date.now() });
}

export class IssuesController {
  readonly state: IssuesTabState;
  readonly project: IssuesProject;
  /** False until the repositories are read. */
  ready = false;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(project: IssuesProject) {
    this.project = project;
    this.state = issuesTabState(project.id);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  bump(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  selectedRepo(): IssuesRepository | null {
    const repos = this.state.repositories || [];
    return repos.find((repo) => repo.path === this.state.selectedRepo) || repos[0] || null;
  }

  repoData(path: string): IssuesRepoData {
    let data = this.state.repos.get(path);
    if (!data) {
      data = issuesRepoData(pageDeps.savedRemote(this.project.id, path));
      this.state.repos.set(path, data);
    }
    return data;
  }

  /** An issue's page, made when it is first asked for. */
  detailOf(path: string, number: number): IssueDetail {
    const { details } = this.repoData(path);
    let detail = details.get(number);
    if (!detail) {
      detail = issueDetail();
      details.set(number, detail);
    }
    return detail;
  }

  /** Read what the view needs when it comes on screen. */
  async open(): Promise<void> {
    void readLinks(this.project.id).then((links) => {
      this.state.links = links;
      this.bump();
    });
    await readRepositories(pageDeps, this.project, this.state);
    this.ready = true;
    this.bump();
    this.showWanted();
    await this.loadShown();
  }

  /** The issue asked for from elsewhere in the shown repository, if any. */
  private showWanted(): void {
    const path = this.selectedRepo()?.path;
    const wanted = path === undefined ? null : wantedIssues.take(this.project.id, path);
    if (path === undefined || !wanted) return;
    const { number } = wanted;
    void showWantedIssue(wanted, {
      open: async () => {
        Object.assign(this.repoData(path), { page: { kind: 'issue', number }, notice: null });
        await loadIssue(this, path, number);
      },
      detail: () => this.detailOf(path, number),
      isShown: () => {
        const { page } = this.repoData(path);
        return page.kind === 'issue' && page.number === number;
      },
      say: (text) => {
        this.notice(path, { kind: 'error', text });
      },
    });
  }

  /** The shown repository's list, unless it is being read or is fresh. */
  async loadShown(): Promise<void> {
    const repo = this.selectedRepo();
    if (!repo || repo.git === false) return;
    const data = this.repoData(repo.path);
    if (data.loading || (!data.error && Date.now() - data.loadedAt < ISSUES_STALE_MS)) return;
    await this.load(repo.path, { maxAge: ISSUES_STALE_MS });
  }

  /** Reads the list, or (`maxAge`) takes one the app has had for no longer. */
  async load(path: string, { more = false, maxAge = 0 } = {}): Promise<void> {
    const data = this.repoData(path);
    const request = ++data.request;
    data.loading = true;
    data.error = null;
    this.bump();
    const answer = await ask<IssuesAnswer>('getIssues', this.project.id, path, withRemote(data.remote, { query: data.query, ...(more && { after: data.endCursor }), ...(maxAge > 0 && { maxAge }) }));
    // A newer read, or another remote, has taken this one's place.
    if (this.state.repos.get(path) !== data || data.request !== request) return;
    data.loading = false;
    applyAnswer(data, answer, more);
    this.bump();
  }

  pickRepo(path: string): void {
    this.state.selectedRepo = path;
    this.bump();
    void this.loadShown();
  }

  /** The list for another query: what was read is of the other one. */
  setQuery(path: string, query: string): void {
    const data = this.repoData(path);
    if (query === data.query && data.loadedAt) return;
    data.query = query;
    data.items = [];
    data.loadedAt = 0;
    void this.load(path);
  }

  /** Another remote: what was read is of the other repository. */
  setRemote(path: string, remote: string): void {
    pageDeps.saveRemote(this.project.id, path, remote);
    const fresh = issuesRepoData(remote, this.repoData(path).query);
    this.state.repos.set(path, fresh);
    void this.load(path);
  }

  /** Read again what is on screen: the list, or the open issue. */
  refresh(path: string): void {
    const { page } = this.repoData(path);
    if (page.kind === 'issue') void loadIssue(this, path, page.number);
    else void this.load(path);
  }

  notice(path: string, notice: Notice | null): void {
    this.repoData(path).notice = notice;
    this.bump();
  }

  /** Open a page: the list, an issue or the new issue. */
  go(path: string, page: Page): void {
    const data = this.repoData(path);
    data.page = page;
    data.notice = null;
    this.bump();
    if (page.kind === 'issue') void loadIssue(this, path, page.number);
    else if (page.kind === 'new') void openNewIssue(this, path);
    else void this.loadShown();
  }

  /** The list as GitHub opens it: open issues. */
  resetQuery(path: string): void {
    this.setQuery(path, DEFAULT_QUERY);
  }
}
