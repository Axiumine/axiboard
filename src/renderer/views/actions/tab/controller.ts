// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's state and loops, as project-actions-view.js keeps them:
// the repositories, per repository the workflows, the runs pages, the
// dispatch forms and workflow files read so far, the notice, the sidebar, the
// 30 s / 5 s reading timer. The React view (ActionsTab.tsx) draws what it
// holds; `paintMain()` and `bump()` mark where the legacy view repainted, so
// the api calls, the timers and the repaints that drop a half-typed field
// follow the same steps.
import type * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { pageDeps } from '../page-deps';
import type { DispatchForm, Entry, Notice, Page, Project, Rate, RepoData, Repository, RunsAnswer, TabState, Workflow, WorkflowFile } from './types';
import { reasonOf } from '../../../../common/unknown-values';
import { kept } from '../kept';
import { dropOldest } from '../run/store';
import { askMain } from '../api-call';

/** The sidebar's Management entries (their data-act) and the page each opens. */
export const MANAGE_NAV: ReadonlyMap<string | undefined, Page> = new Map<string | undefined, Page>([
  ['nav-pending', { kind: 'pending' }], ['nav-caches', { kind: 'caches' }], ['nav-runners', { kind: 'runners' }], ['nav-deployments', { kind: 'deployments' }],
]);

export const ACT_LIST_POLL_MS = 30_000;
export const ACT_RUN_POLL_MS = 5_000;
export const ACT_BACKGROUND_POLL_MS = 60_000;
export const ACT_STALE_MS = 60_000;
export const ACT_LOW_BUDGET = 200;
export const ACT_SIDE_SHOWN = 50;
const ACT_AFTER_CHANGE_MS = [2500, 8000];

/** What window.api answers with, as far as the tab reads it. */
export interface Answer {
  ok?: boolean; error?: string; code?: string; remotes?: { name: string; slug: string }[]; rate?: Rate;
  workflows?: Workflow[]; lockfile?: boolean; repo?: RepoData['repo']; message?: string; runId?: number;
  branches?: string[]; tags?: string[];
  [key: string]: unknown;
}

let actSeq = 0;

/** Call a preload method; a missing one or a throw comes back as { error }. */
export function actApi<T = object>(name: string, ...args: unknown[]): Promise<Answer & T>;
export function actApi(name: string, ...args: unknown[]): Promise<unknown> {
  return askMain(name, args, reasonOf);
}

export function actEntry<T>(): Entry<T> {
  return { data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0 };
}

export function actRepoData(remote: string | null = null): RepoData {
  return {
    remote, remotes: [], repo: null,
    workflows: actEntry(),
    page: { kind: 'runs', workflowId: null },
    stack: [], query: '', pageNo: 1,
    runs: new Map(), dispatch: new Map(), files: new Map(), extra: new Map(),
    rate: null, sideAll: false,
  };
}

const tabStates = new Map<string, TabState>();

export function actTabState(projectId: string): TabState {
  let state = tabStates.get(projectId);
  if (!state) {
    state = { repositories: null, selectedRepo: null, repos: new Map(), notice: null, dialogOpen: false, sideOpen: false, timer: null };
    tabStates.set(projectId, state);
  }
  return state;
}

/** Forget every project's state (tests: one window per case). */
export function resetActionsTabState(): void {
  for (const state of tabStates.values()) if (state.timer) clearTimeout(state.timer);
  tabStates.clear();
}

export function actRunsKey(data: RepoData): string {
  return `${data.page.kind === 'runs' ? data.page.workflowId || '' : ''}|${data.query.trim()}|${data.pageNo}`;
}

export function actWorkflow(data: RepoData, id: number | string | null): Workflow | null {
  const list = data.workflows.data?.workflows || [];
  return list.find(w => String(w.id) === String(id)) || null;
}

export function actRemoteOpts(data: RepoData, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return data.remote ? { remote: data.remote, ...extra } : { ...extra };
}

export function actPollDelay(data: RepoData, { focused = true } = {}): number | null {
  if (data.rate && data.rate.remaining < ACT_LOW_BUDGET) return null;
  const page = data.page;
  let delay: number | null = null;
  if (page.kind === 'runs') delay = ACT_LIST_POLL_MS;
  else if (page.kind === 'run' || page.kind === 'job') {
    const entry = kept(data.extra, `run:${page.runId}@${page.attempt || ''}`);
    const run = entry?.data?.run;
    const job = page.kind === 'job' ? kept(data.extra, `job:${page.jobId}`)?.data?.job : null;
    if ((run && AM.runStillGoing(run, entry?.data?.jobs)) || (job && AM.isActive(job.status))) delay = ACT_RUN_POLL_MS;
  } else if (page.kind === 'deployments' || page.kind === 'pending') delay = ACT_LIST_POLL_MS;
  if (delay !== null && !focused) delay = Math.max(delay, ACT_BACKGROUND_POLL_MS);
  return delay;
}

/** Pages of other components (a run, a job, Management) read through this: they paint and load themselves. */
export interface PageHooks {
  load?(controller: ActionsTabController, page: Page, opts: { quiet: boolean }): void;
  /** A click on a `data-act` the tab does not know: the run and Management pages' own. */
  click?(controller: ActionsTabController, target: HTMLElement, event: React.MouseEvent): void;
}

/** `maxAge`: a list the app has had for no longer than this will do. */
interface ReadOptions { quiet?: boolean; maxAge?: number }

export class ActionsTabController {
  readonly state: TabState;
  private listeners = new Set<() => void>();
  private version = 0;
  /** Bumped by every repaint of the page area that the legacy view did as a whole (not the typing-held list repaint). */
  epoch = 0;
  /** The legacy view put the full-page error where the page was, until the next repaint of it. */
  mainError: Entry<unknown> | null = null;
  mounted = false;
  /** False until the repositories are read the first time (the "Reading repositories…" body). */
  ready = false;
  hooks: PageHooks = {};
  /** Whether the tab is the one on screen (actActiveBody); the island sets it. */
  isActive: () => boolean = () => true;
  /** The `is-side-open` class and aria-expanded as the legacy DOM had them: set at a toggle and at a full paint, not when a page opens. */
  sideDom = false;
  /** The dialog on screen (a confirmation, "Run workflow", "Create status badge"): the tab draws it beside its page, as a portal over the window. */
  dialog: { key: number; node: React.ReactNode } | null = null;
  private dialogSeq = 0;
  /** The summary line as the legacy view last wrote it: at a full paint, a repaint of the page and when the workflows were read. */
  summary = '';

  readonly project: Project;

  constructor(project: Project) {
    this.project = project;
    this.state = actTabState(project.id);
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

  showDialog(node: React.ReactNode): void {
    this.dialog = { key: ++this.dialogSeq, node };
    this.bump();
  }

  closeDialog(): void {
    if (!this.dialog) return;
    this.dialog = null;
    this.bump();
  }

  // --- State ---

  selectedRepo(): Repository | null {
    const repos = this.state.repositories || [];
    return repos.find(r => r.path === this.state.selectedRepo) || repos[0] || null;
  }

  repoData(path: string): RepoData {
    let data = this.state.repos.get(path);
    if (!data) {
      const saved = pageDeps.prSavedRemote(this.project.id, path) ?? null;
      data = actRepoData(saved);
      this.state.repos.set(path, data);
    }
    return data;
  }

  /** The data of the selected repository, or null. */
  current(): { repo: Repository; data: RepoData } | null {
    const repo = this.selectedRepo();
    return repo ? { repo, data: this.repoData(repo.path) } : null;
  }

  // --- Lifecycle (renderProjectActionsTab) ---

  private releasing = false;

  start(): void {
    this.releasing = false;
    // React's StrictMode runs an effect, its cleanup and the effect again at once: the second start finds the first one's.
    if (this.mounted) return;
    const state = this.state;
    this.mounted = true;
    if (!state.selectedRepo) {
      // The repository chosen in another Git view, the first time.
      const pulls = pageDeps.prTabState(this.project.id).selectedRepo;
      const history = pageDeps.gitGraphState(this.project.id).selectedRepo;
      const changes = pageDeps.gitTabState(this.project.id).selectedRepo;
      state.selectedRepo = pulls || history || changes || null;
    }
    const paths = pageDeps.prRepoPaths(this.project);
    const stale = !!state.repositories && !pageDeps.prSameSet(state.repositories.map(r => r.path), paths);
    if (state.repositories && !stale) {
      this.ready = true;
      this.paint();
      this.ensureLoaded({ maxAge: ACT_STALE_MS });
      this.schedule();
      return;
    }
    this.ready = false;
    this.bump();
    const load = pageDeps.prLoadRepositories(this.project, state);
    void load.then(() => {
      if (!this.mounted) return;
      this.ready = true;
      this.paint();
      this.ensureLoaded({ maxAge: ACT_STALE_MS });
      this.schedule();
    });
  }

  /** The effect's cleanup: stops unless a start follows at once (StrictMode's second run). */
  release(): void {
    this.releasing = true;
    queueMicrotask(() => { if (this.releasing) this.stop(); });
  }

  stop(): void {
    this.mounted = false;
    if (this.state.timer) clearTimeout(this.state.timer);
    this.state.timer = null;
  }

  /** actPaint: the shell is drawn again for the selected repository. */
  paint(): void {
    const repo = this.selectedRepo();
    if (repo) this.state.selectedRepo = repo.path;
    this.epoch++;
    this.mainError = null;
    this.sideDom = this.state.sideOpen;
    if (repo) this.summary = this.summaryText(this.repoData(repo.path));
    this.bump();
  }

  /** actPaintMain: the page area drawn again. `force` repaints a field that has the focus. */
  paintMain({ force = false } = {}): void {
    const current = this.current();
    if (!current) return;
    const page = current.data.page;
    this.summary = this.summaryText(current.data);
    const active = document.activeElement;
    const typing = !!active && active.id === 'act-query' && !!document.getElementById('act-main')?.contains(active);
    this.mainError = null;
    if (!(!force && typing && page.kind === 'runs' && document.getElementById('act-runs-list'))) this.epoch++;
    this.bump();
  }

  // --- Notice ---

  setNotice(notice: Notice | null): void {
    this.state.notice = notice;
    this.state.noticeAt = Date.now();
    this.bump();
  }

  dropOldNotice(): void {
    if (this.state.notice && Date.now() - (this.state.noticeAt || 0) > 1500) this.setNotice(null);
  }

  // --- The pages ---

  go(page: Page, { replace = false } = {}): void {
    const current = this.current();
    if (!current) return;
    const { data } = current;
    this.dropOldNotice();
    if (!replace) data.stack.push(data.page);
    if (data.stack.length > 30) data.stack.shift();
    data.page = page;
    if (page.kind === 'runs') data.pageNo = page.pageNo || 1;
    this.state.sideOpen = false;
    this.repaint();
    this.loadPage();
  }

  back(): void {
    const current = this.current();
    if (!current) return;
    const { data } = current;
    this.dropOldNotice();
    const previous = data.stack.pop() || { kind: 'runs', workflowId: null } as Page;
    data.page = previous;
    if (previous.kind === 'runs') data.pageNo = previous.pageNo || 1;
    this.repaint();
    this.loadPage();
  }

  repaint(): void {
    this.paintMain({ force: true });
    this.schedule();
  }

  summaryText(data: RepoData): string {
    const repo = data.repo;
    if (!repo) return data.workflows.loading ? 'Reading workflows…' : '';
    const n = (data.workflows.data?.workflows || []).length;
    return `${repo.nameWithOwner} · ${n} ${n === 1 ? 'workflow' : 'workflows'}`;
  }

  // --- Reading ---

  async loadWorkflows(repoPath: string, { quiet = false } = {}): Promise<void> {
    const data = this.repoData(repoPath);
    const entry = data.workflows;
    const request = ++actSeq;
    entry.request = request;
    entry.loading = true;
    if (!quiet) this.bump();
    const result = await actApi('getActionsWorkflows', this.project.id, repoPath, actRemoteOpts(data));
    if (entry.request !== request) return;
    entry.loading = false;
    if (Array.isArray(result.remotes)) data.remotes = result.remotes;
    if (result.ok) {
      entry.data = { workflows: result.workflows || [], lockfile: !!result.lockfile };
      entry.error = null;
      entry.errorCode = null;
      entry.loadedAt = Date.now();
      data.repo = result.repo || data.repo;
      if (result.rate) data.rate = result.rate;
    } else {
      entry.error = result.error ?? null;
      entry.errorCode = result.code || null;
    }
    if (this.mounted && this.state.selectedRepo === repoPath) {
      if (!result.ok && data.page.kind === 'runs') {
        this.mainError = entry;
        this.bump();
      } else if (data.page.kind === 'runs' && data.page.workflowId) {
        this.paintMain();
        void this.loadDispatchInfo(repoPath, data.page.workflowId);
      } else {
        this.summary = this.summaryText(data);
        this.bump();
      }
    }
  }

  async loadRuns({ quiet = false, ...age }: ReadOptions = {}): Promise<void> {
    const current = this.current();
    if (!current) return;
    const { repo, data } = current;
    const key = actRunsKey(data);
    let entry = data.runs.get(key);
    if (!entry) { entry = actEntry<RunsAnswer>(); data.runs.set(key, entry); }
    const request = ++actSeq;
    entry.request = request;
    entry.loading = true;
    if (!quiet) this.paintMain();
    const workflowId = data.page.kind === 'runs' ? data.page.workflowId || null : null;
    const result = await actApi<RunsAnswer>('getActionsRuns', this.project.id, repo.path, actRemoteOpts(data, {
      workflowId, page: data.pageNo, perPage: 25, query: data.query.trim(), ...age,
    }));
    if (entry.request !== request) return;
    entry.loading = false;
    if (Array.isArray(result.remotes)) data.remotes = result.remotes;
    if (result.ok) {
      entry.data = result;
      entry.error = null;
      entry.loadedAt = Date.now();
      if (result.rate) data.rate = result.rate;
    } else {
      entry.error = result.error ?? null;
      entry.errorCode = result.code || null;
      if (quiet && entry.data) this.setNotice({ kind: 'error', text: result.error || '' });
    }
    // Keep the map small: the pages read last stay.
    dropOldest(data.runs, 40);
    if (this.state.selectedRepo === repo.path && data.page.kind === 'runs' && actRunsKey(data) === key) this.paintMain();
    this.schedule();
  }

  async loadDispatchInfo(repoPath: string, workflowId: number | string): Promise<void> {
    const data = this.repoData(repoPath);
    const workflow = actWorkflow(data, workflowId);
    if (!workflow || workflow.dynamic) return;
    const key = `${workflow.id}@`;
    let entry = data.dispatch.get(key);
    if (!entry) { entry = actEntry<DispatchForm>(); data.dispatch.set(key, entry); }
    if (entry.loading || (entry.data && Date.now() - entry.loadedAt < ACT_STALE_MS)) return;
    entry.loading = true;
    const result = await actApi<DispatchForm>('getActionsDispatchForm', this.project.id, repoPath, actRemoteOpts(data, { workflowId: workflow.id }));
    entry.loading = false;
    if (result.ok) { entry.data = result; entry.loadedAt = Date.now(); } else { entry.error = result.error ?? null; }
    if (data.page.kind === 'runs' && String(data.page.workflowId) === String(workflow.id)) this.paintMain();
  }

  async loadFile(filePath: string, ref: string): Promise<void> {
    const current = this.current();
    if (!current) return;
    const { repo, data } = current;
    const key = `${filePath}@${ref}`;
    let entry = data.files.get(key);
    if (!entry) { entry = actEntry<WorkflowFile>(); data.files.set(key, entry); }
    entry.loading = true;
    this.paintMain();
    const result = await actApi<WorkflowFile>('getActionsWorkflowFile', this.project.id, repo.path, actRemoteOpts(data, { path: filePath, ref }));
    entry.loading = false;
    if (result.ok) { entry.data = result; entry.error = null; } else { entry.error = result.error ?? null; entry.errorCode = result.code || null; }
    if (data.page.kind === 'run' ? data.page.tab === 'workflow' : data.page.kind === 'file' && data.page.path === filePath && data.page.ref === ref) this.paintMain(); // a run's tab shows it too
  }

  /** What the page on screen needs, read now; for the runs, a list the app has had for no longer than `maxAge` will do. */
  loadPage({ quiet = false, ...age }: ReadOptions = {}): void {
    const current = this.current();
    if (!current || current.repo.git === false) return;
    const { repo, data } = current;
    const page = data.page;
    if (page.kind === 'runs') {
      void this.loadRuns({ quiet, ...age });
      if (page.workflowId) void this.loadDispatchInfo(repo.path, page.workflowId);
    } else if (page.kind === 'file') {
      void this.loadFile(page.path, page.ref);
    } else {
      this.hooks.load?.(this, page, { quiet });
    }
  }

  /** Read the workflows (when never read, or long ago) and the page on screen, whose runs may be `maxAge` old. */
  ensureLoaded(age: Pick<ReadOptions, 'maxAge'> = {}): void {
    const current = this.current();
    if (!current || current.repo.git === false) return;
    const { repo, data } = current;
    if (!data.workflows.loading && (!data.workflows.data || Date.now() - data.workflows.loadedAt > 5 * ACT_STALE_MS)) void this.loadWorkflows(repo.path);
    this.loadPage({ quiet: true, ...age });
  }

  refresh({ notice = false } = {}): void {
    const current = this.current();
    if (!current) return;
    if (notice) this.setNotice(null);
    void this.loadWorkflows(current.repo.path, { quiet: true });
    this.loadPage({ quiet: true });
  }

  /**
   * After a change: GitHub shows a new or cancelled run a moment later, and its
   * copies catch up over a few seconds, so a first read can still give the old
   * state. Read twice; with ETags, the second costs nothing when nothing changed.
   */
  refreshSoon(): void {
    for (const ms of ACT_AFTER_CHANGE_MS) setTimeout(() => { if (this.mounted && this.isActive()) this.loadPage({ quiet: true }); }, ms);
  }

  // --- Reading again by itself ---

  schedule(): void {
    const state = this.state;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    const current = this.current();
    if (!current || !this.mounted || !this.isActive()) return;
    const { data } = current;
    const focused = document.hasFocus();
    const delay = actPollDelay(data, { focused });
    if (data.rate && data.rate.remaining < ACT_LOW_BUDGET && !state.notice) {
      const at = data.rate.resetAt ? new Date(data.rate.resetAt).toTimeString().slice(0, 5) : 'within the hour';
      this.setNotice({ kind: 'error', text: `GitHub's hourly budget for this account is almost used up (${data.rate.remaining} requests left): the view stops reading by itself until ${at}. Refresh still works.` });
    }
    if (delay === null) return;
    state.timer = setTimeout(() => {
      state.timer = null;
      if (!this.mounted || !this.isActive() || state.dialogOpen) { this.schedule(); return; }
      this.loadPage({ quiet: true });
    }, delay);
  }

  /** A workflow enabled or disabled: its state and whether it can run are read again. */
  workflowChanged(repoPath: string, workflowId: number | string | null): void {
    this.repoData(repoPath).dispatch.delete(`${workflowId}@`);
    void this.loadWorkflows(repoPath);
  }

  /** The window came back to the front: what changed on GitHub meanwhile shows up, and the polling speeds up again. */
  onWindowFocus = (): void => {
    if (!this.mounted || !this.isActive() || this.state.dialogOpen) return;
    this.ensureLoaded();
    this.schedule();
  };
}
