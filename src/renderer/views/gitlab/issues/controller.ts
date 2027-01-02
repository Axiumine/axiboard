// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab Issues view's reading and its place: the shown repository's filter and page of issues, which page is open
// (the list, an issue, the new issue), and the sessions filed under its issues. The React view draws what it holds; an
// issue's own page and its changes are in issue-controller.ts.
import { withState } from '../../../../../shared/src/gitlab-issue-filter';
import type { GitlabIssueFilter, StateFilter } from '../../../../../shared/src/gitlab-issue-filter';
import type { GitlabProject, GitlabLink } from '../page-deps';
import { ask } from './api';
import { showWantedIssue, wantedGitlabIssues } from '../../issues/wanted-issue';
import { loadIssue, openNewIssue } from './issue-controller';
import { issueDetail, issuesData, issuesDataFor, resetIssuesState } from './model';
import type { IssueDetail, IssuesAnswer, IssuesData, IssuesTarget, Notice, Page } from './model';

/** Showing the view again reads the list once it is older than this. */
export const ISSUES_STALE_MS = 60_000;

async function readLinks(projectId: string): Promise<GitlabLink[]> {
  try {
    const plan = await window.api.getProjectPlan(projectId);
    return (plan?.links ?? []).filter((link) => link.file === 'gitlab-issues');
  } catch {
    return [];
  }
}

const sameTarget = (a: IssuesTarget | null, b: IssuesTarget): boolean => !!a && a.remote === b.remote && a.host === b.host && a.path === b.path;

/** The counts of a first page; the pages after it keep them. */
const countsOf = (answer: IssuesAnswer): Pick<IssuesData, 'openCount' | 'closedCount'> => ({ openCount: answer.openCount ?? null, closedCount: answer.closedCount ?? null });

function applyAnswer(data: IssuesData, answer: IssuesAnswer, more: boolean): void {
  if (!answer.ok) {
    data.error = answer.error || 'Could not read the issues.';
    return;
  }
  const known = new Set(more ? data.items.map((issue) => issue.number) : []);
  const added = (answer.items ?? []).filter((issue) => !known.has(issue.number));
  data.items = more ? [...data.items, ...added] : added;
  Object.assign(data, more ? {} : countsOf(answer), { nextPage: answer.nextPage ?? null, page: Number(answer.page) || 1, error: null, loadedAt: Date.now() });
}

export class IssuesController {
  readonly project: GitlabProject;
  /** The repository's folder. */
  readonly path: string;
  readonly data: IssuesData;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(project: GitlabProject, path: string) {
    this.project = project;
    this.path = path;
    this.data = issuesDataFor(project.id, path);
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

  /** The options of a call: the remote in use, and what the call is about. */
  opts(extra: Record<string, unknown> = {}): Record<string, unknown> {
    const remote = this.data.target?.remote;
    return remote ? { remote, ...extra } : extra;
  }

  /** An issue's page, made when it is first asked for. */
  detailOf(number: number): IssueDetail {
    const { details } = this.data;
    let detail = details.get(number);
    if (!detail) {
      detail = issueDetail();
      details.set(number, detail);
    }
    return detail;
  }

  /** Read what the view needs when it comes on screen: the sessions on issues, and the list, unless it is fresh. */
  async open(target: IssuesTarget): Promise<void> {
    const { data } = this;
    // Another remote is another project: what was read is of the other one.
    // The count of reads goes on, so a read of the other one that is still on its way is dropped when it arrives.
    if (!sameTarget(data.target, target)) Object.assign(data, issuesData(), { target, links: data.links, request: data.request + 1 });
    void readLinks(this.project.id).then((links) => {
      data.links = links;
      this.bump();
    });
    this.showWanted();
    await this.loadShown();
  }

  /** The issue asked for from elsewhere, if any. */
  private showWanted(): void {
    const wanted = wantedGitlabIssues.take(this.project.id, this.path);
    if (!wanted) return;
    const { number } = wanted;
    void showWantedIssue(wanted, {
      open: async () => {
        Object.assign(this.data, { view: { kind: 'issue', number }, notice: null });
        await loadIssue(this, number);
      },
      detail: () => this.detailOf(number),
      isShown: () => this.data.view.kind === 'issue' && this.data.view.number === number,
      say: (text) => {
        this.notice({ kind: 'error', text });
      },
    });
  }

  /** The list, unless it is being read or is fresh. */
  async loadShown(): Promise<void> {
    const { data } = this;
    if (data.loading || (!data.error && Date.now() - data.loadedAt < ISSUES_STALE_MS)) return;
    await this.load({ maxAge: ISSUES_STALE_MS });
  }

  /** Reads the list, or (`maxAge`) takes one the app has had for no longer. */
  async load({ more = false, maxAge = 0 } = {}): Promise<void> {
    const { data } = this;
    if (more && !data.nextPage) return;
    const request = ++data.request;
    data.loading = true;
    data.error = null;
    this.bump();
    const answer = await ask<IssuesAnswer>('getGitlabIssues', this.project.id, this.path, this.opts({ filter: data.filter, page: more ? data.nextPage : 1, ...(maxAge > 0 && { maxAge }) }));
    // A newer read, or another remote, has taken this one's place.
    if (data.request !== request) return;
    data.loading = false;
    applyAnswer(data, answer, more);
    this.bump();
  }

  /** The list for another filter: what was read is of the other one. */
  setFilter(filter: GitlabIssueFilter): void {
    const { data } = this;
    data.filter = filter;
    data.items = [];
    data.loadedAt = 0;
    void this.load();
  }

  /** The Open, Closed or All tab of the list. */
  setState(state: StateFilter): void {
    this.setFilter(withState(this.data.filter, state));
  }

  /** Read again what is on screen: the list, or the open issue. */
  refresh(): void {
    const { view } = this.data;
    if (view.kind === 'issue') void loadIssue(this, view.number);
    else void this.load();
  }

  notice(notice: Notice | null): void {
    this.data.notice = notice;
    this.bump();
  }

  /** Open a page: the list, an issue or the new issue. */
  go(page: Page): void {
    const { data } = this;
    data.view = page;
    data.notice = null;
    this.bump();
    if (page.kind === 'issue') void loadIssue(this, page.number);
    else if (page.kind === 'new') void openNewIssue(this);
    else void this.loadShown();
  }
}

const controllers = new Map<string, IssuesController>();

/** The controller of a repository of a project: the same one while the app runs, so what a view subscribes to stays. */
export function issuesController(project: GitlabProject, path: string): IssuesController {
  const key = `${project.id}\u0000${path}`;
  let controller = controllers.get(key);
  if (!controller) {
    controller = new IssuesController(project, path);
    controllers.set(key, controller);
  }
  return controller;
}

/** Forget every controller and what the repositories kept (tests). */
export function resetIssuesControllers(): void {
  controllers.clear();
  resetIssuesState();
}
