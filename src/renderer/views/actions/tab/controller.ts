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
import { pageDeps } from '../page-deps';
import type { Entry, Notice, Page, Project, RepoData, Repository, TabState } from './types';
import { actRemoteOpts, actApi, actEntry, actRunsKey, actWorkflow } from './data';
import type { Answer } from './data';
import { ACT_BACKGROUND_POLL_MS, ACT_LIST_POLL_MS, ACT_RUN_POLL_MS, actPollDelay, scheduleRead } from './polling';
import { ACT_STALE_MS, readDispatchInfo, readFile, readRuns, readWorkflows } from './reading';
import type { ReadOptions } from './reading';

export { actApi, actEntry, actRemoteOpts, actRunsKey, actWorkflow, ACT_BACKGROUND_POLL_MS, ACT_LIST_POLL_MS, ACT_RUN_POLL_MS, ACT_STALE_MS, actPollDelay };
export type { Answer };

/** The sidebar's Management entries (their data-act) and the page each opens. */
export const MANAGE_NAV: ReadonlyMap<string | undefined, Page> = new Map<string | undefined, Page>([
  ['nav-pending', { kind: 'pending' }],
  ['nav-caches', { kind: 'caches' }],
  ['nav-runners', { kind: 'runners' }],
  ['nav-deployments', { kind: 'deployments' }],
]);

const ACT_AFTER_CHANGE_MS = [2500, 8000];

export function actRepoData(remote: string | null = null): RepoData {
  return {
    remote,
    remotes: [],
    repo: null,
    workflows: actEntry(),
    page: { kind: 'runs', workflowId: null },
    stack: [],
    query: '',
    pageNo: 1,
    runs: new Map(),
    dispatch: new Map(),
    files: new Map(),
    extra: new Map(),
    rate: null,
    sideAll: false,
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

/** Pages of other components (a run, a job, Management) read through this: they paint and load themselves. */
export interface PageHooks {
  load?(controller: ActionsTabController, page: Page, opts: { quiet: boolean }): void;
  /** A click on a `data-act` the tab does not know: the run and Management pages' own. */
  click?(controller: ActionsTabController, target: HTMLElement, event: React.MouseEvent): void;
}

/** Whether the user is typing in the filter of the runs, which a draw must leave alone. */
function typingInFilter(): boolean {
  const active = document.activeElement;
  return !!active && active.id === 'act-query' && !!document.getElementById('act-main')?.contains(active);
}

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
    return () => {
      this.listeners.delete(listener);
    };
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
    return repos.find((r) => r.path === this.state.selectedRepo) || repos[0] || null;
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
    const stale =
      !!state.repositories &&
      !pageDeps.prSameSet(
        state.repositories.map((r) => r.path),
        paths,
      );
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
    queueMicrotask(() => {
      if (this.releasing) this.stop();
    });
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
    const typing = typingInFilter();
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
    const previous: Page = data.stack.pop() || { kind: 'runs', workflowId: null };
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

  loadWorkflows(repoPath: string, { quiet = false } = {}): Promise<void> {
    return readWorkflows(this, repoPath, quiet);
  }

  loadRuns(options: ReadOptions = {}): Promise<void> {
    return readRuns(this, options);
  }

  loadDispatchInfo(repoPath: string, workflowId: number | string): Promise<void> {
    return readDispatchInfo(this, repoPath, workflowId);
  }

  loadFile(filePath: string, ref: string): Promise<void> {
    return readFile(this, filePath, ref);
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
    for (const ms of ACT_AFTER_CHANGE_MS)
      setTimeout(() => {
        if (this.mounted && this.isActive()) this.loadPage({ quiet: true });
      }, ms);
  }

  // --- Reading again by itself ---

  schedule(): void {
    scheduleRead(this);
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
