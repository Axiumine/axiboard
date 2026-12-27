// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Merge Requests view's reading and its place: the shown folder's filters and page of merge requests, which page
// is open (the list, a merge request, the new one), and the sessions filed under its merge requests. The React views
// draw what it holds; a merge request's own page and its changes are in mr-controller.ts.
import type { GitlabProject } from '../page-deps';
import type { GitlabTarget } from '../model';
import { ask } from './api';
import { listOptions } from './filters';
import { loadMr, openNewMr } from './mr-controller';
import { emptyData, emptyDetail, emptyFilters } from './model';
import type { Filters, ListAnswer, MrDetail, MrState, MrsData, Notice, Page, PlanLink } from './model';
import { newMrs, wantedMrs, type WantedMr } from './wanted-mr';

/** Showing the view again reads the list once it is older than this. */
export const MRS_STALE_MS = 60_000;

async function readLinks(projectId: string): Promise<PlanLink[]> {
  try {
    const plan = await window.api.getProjectPlan(projectId);
    return plan?.links || [];
  } catch {
    return [];
  }
}

const keyOf = (target: GitlabTarget): string => `${target.host}/${target.path}@${target.remote}`;

function apply(data: MrsData, answer: ListAnswer, more: boolean): void {
  data.remotes = answer.remotes || data.remotes;
  if (!answer.ok) {
    data.error = answer.error || 'Could not read the merge requests.';
    return;
  }
  const known = new Set(more ? data.items.map((item) => item.iid) : []);
  const added = (answer.items || []).filter((item) => !known.has(item.iid));
  data.items = more ? [...data.items, ...added] : added;
  data.counts = answer.counts ?? data.counts;
  Object.assign(data, { nextPage: answer.nextPage ?? null, decorated: answer.decorated === true, error: null, loadedAt: Date.now() });
}

export class MrsController {
  readonly project: GitlabProject;
  readonly path: string;
  target: GitlabTarget;
  data: MrsData;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(project: GitlabProject, path: string, target: GitlabTarget) {
    this.project = project;
    this.path = path;
    this.target = target;
    this.data = emptyData(keyOf(target));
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

  /** The remote asked for in every call: the one the tab shows. */
  get remote(): string {
    return this.target.remote;
  }

  /** The tab shows another project or remote: what was read is of the other one. */
  retarget(target: GitlabTarget): void {
    if (keyOf(target) === this.data.key) return;
    this.target = target;
    this.data = emptyData(keyOf(target));
  }

  /** A merge request's page, made when it is first asked for. */
  detailOf(iid: number): MrDetail {
    let detail = this.data.details.get(iid);
    if (!detail) {
      detail = emptyDetail();
      this.data.details.set(iid, detail);
    }
    return detail;
  }

  /** Read what the view needs when it comes on screen. */
  async open(): Promise<void> {
    void readLinks(this.project.id).then((links) => {
      this.data.links = links;
      this.bump();
    });
    const wanted = wantedMrs.take(this.project.id, this.path);
    if (wanted) void this.showWanted(wanted);
    if (newMrs.take(this.project.id, this.path)) this.go({ kind: 'new' });
    const { data } = this;
    if (data.loading || (!data.error && Date.now() - data.loadedAt < MRS_STALE_MS)) return;
    await this.load({ maxAge: MRS_STALE_MS });
  }

  /** A page of the list: the first, or (more) the next. With `maxAge`, one the app has had for no longer will do. */
  async load({ more = false, maxAge = 0 } = {}): Promise<void> {
    const { data } = this;
    const request = ++data.request;
    data.loading = true;
    data.error = null;
    if (!more) data.page = 1;
    else data.page = data.nextPage ?? data.page;
    this.bump();
    const answer = await ask<ListAnswer>('getGitlabMergeRequests', this.project.id, this.path, { remote: this.remote, ...listOptions(data.filters, data.page), ...(maxAge > 0 && { maxAge }) });
    // A newer read, or another project, has taken this one's place.
    if (this.data !== data || data.request !== request) return;
    data.loading = false;
    apply(data, answer, more);
    this.bump();
  }

  /** The list for other filters: what was read is of the others. */
  setFilters(patch: Partial<Filters>): void {
    const { data } = this;
    data.filters = { ...data.filters, ...patch };
    data.items = [];
    data.loadedAt = 0;
    void this.load();
  }

  setState(state: MrState): void {
    if (state !== this.data.filters.state) this.setFilters({ state });
  }

  /** No filter on, in the state the list has. */
  clear(): void {
    this.setFilters({ ...emptyFilters(this.data.filters.state) });
  }

  /** Read again what is on screen: the list, or the open merge request. */
  refresh(): void {
    const { view } = this.data;
    if (view.kind === 'mr') void loadMr(this, view.iid);
    else void this.load();
  }

  notice(notice: Notice | null): void {
    this.data.notice = notice;
    this.bump();
  }

  private turnTo(page: Page): void {
    this.data.view = page;
    this.data.notice = null;
    this.bump();
  }

  /** The page of a merge request asked for from elsewhere: it is read now, and tells whether that is still open. */
  private async showWanted({ iid, onGone }: WantedMr): Promise<void> {
    const page: Page = { kind: 'mr', iid };
    this.turnTo(page);
    await loadMr(this, iid);
    const { head, error, loading } = this.detailOf(iid);
    // Still loading: the user asked for it again meanwhile, and its page will tell.
    if (!onGone || loading || (head?.state === 'opened' && !error)) return;
    onGone();
    // One that could not be read says why in its page.
    if (!error && this.data.view === page) this.notice({ kind: 'error', text: `!${iid} is no longer open.` });
  }

  /** Open a page: the list, a merge request or the new one. */
  go(page: Page): void {
    this.turnTo(page);
    if (page.kind === 'mr') void loadMr(this, page.iid);
    else if (page.kind === 'new') void openNewMr(this);
    else void this.open();
  }
}

const controllers = new Map<string, MrsController>();

/** The controller of a project's folder, made when it is first asked for, and pointed at the project the tab shows. */
export function mrsController(project: GitlabProject, path: string, target: GitlabTarget): MrsController {
  const id = `${project.id}\n${path}`;
  let ctl = controllers.get(id);
  if (!ctl) {
    ctl = new MrsController(project, path, target);
    controllers.set(id, ctl);
  }
  ctl.retarget(target);
  return ctl;
}

/** What is held of the merge requests of a project's folder; null before they are shown. */
export const mrsDataOf = (projectId: string, path: string): MrsData | null => controllers.get(`${projectId}\n${path}`)?.data ?? null;

/** Forget every controller (tests). */
export function resetMrsControllers(): void {
  controllers.clear();
}
