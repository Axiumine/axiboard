// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// store.ts — what the Pipelines view keeps while the app runs, for one project folder on one remote: where the view
// is (the list, a pipeline, a job, the CI file, a Manage list), what main answered for each of them, the filters of
// the list, the notice of the last change, and the dialog that is open. The components draw what it holds; it reads
// again while a pipeline or a job goes (poll), and after a change.
import { isActive } from './format';
import type { CiFile, Edited, Filters, JobDetail, JobLog, ManageAnswer, Page, PipelineDetail, PipelineList, RunForm, Schedule, Section } from './types';
import { wantedPipelines, type WantedPipeline } from './wanted-pipeline';

type ApiMethod = 'getGitlabPipelines' | 'getGitlabPipeline' | 'getGitlabJob' | 'getGitlabJobLog' | 'getGitlabCiFile' | 'getGitlabRunForm' | 'getGitlabPipelinesManage' | 'editGitlabPipelines' | 'saveGitlabJobLog' | 'saveGitlabJobArtifacts';

/** What main answers: the data with `ok`, a failure with its words, or a download the user cancelled. */
export type Answer<T> = (T & { ok: true; cancelled?: undefined }) | { ok?: false; error: string; code?: string; cancelled?: undefined } | { cancelled: true; ok?: undefined; error?: undefined; code?: undefined };

/** One thing the view reads: what it got, whether it is being read, and what went wrong. */
export interface Entry<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  code: string | null;
  /** When it was last read, as Date.now() says. */
  at: number;
  /** The number of the read whose answer counts: an older one that comes late is dropped. */
  serial: number;
}

export interface Notice {
  text: string;
  error: boolean;
}

/** A dialog that is open over the page. */
export type Dialog = { kind: 'confirm'; title: string; body: string; primaryLabel: string; danger: boolean; params: Record<string, unknown>; after?: (result: Edited) => void } | { kind: 'run' } | { kind: 'schedule'; schedule: Schedule | null };

export interface ManageFilters {
  page: number;
  state: string;
  environment: string;
}

export const LIST_EVERY_MS = 30_000;
export const PIPELINE_EVERY_MS = 5000;
export const JOB_EVERY_MS = 5000;
export const LOG_EVERY_MS = 3000;
/** After a change GitLab takes a moment to show it: the page is read again at these times. */
export const AFTER_CHANGE_MS = [1500, 5000];

const newEntry = <T>(): Entry<T> => ({ data: null, loading: false, error: null, code: null, at: 0, serial: 0 });
const messageOf = (err: unknown): string => (err instanceof Error && err.message ? err.message : String(err));

export class PipelinesStore {
  readonly projectId: string;
  readonly repoPath: string;
  readonly remote: string;
  page: Page = { kind: 'list' };
  filters: Filters = { status: '', ref: '', source: '', username: '' };
  listPage = 1;
  notice: Notice | null = null;
  dialog: Dialog | null = null;
  busy = false;
  readonly list = newEntry<PipelineList>();
  readonly ci = newEntry<CiFile>();
  readonly pipelines = new Map<number, Entry<PipelineDetail>>();
  readonly jobs = new Map<number, Entry<JobDetail>>();
  readonly logs = new Map<number, Entry<JobLog>>();
  readonly manages = new Map<string, Entry<ManageAnswer>>();
  readonly manageFilters: Record<Section, ManageFilters> = {
    schedules: { page: 1, state: '', environment: '' },
    runners: { page: 1, state: '', environment: '' },
    environments: { page: 1, state: 'available', environment: '' },
    deployments: { page: 1, state: '', environment: '' },
  };
  private readonly trail: Page[] = [];
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(projectId: string, repoPath: string, remote: string) {
    this.projectId = projectId;
    this.repoPath = repoPath;
    this.remote = remote;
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

  /** Stop what is waiting to read again (the view is gone). */
  dispose(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  /** One call to main for this folder and remote; a failure of the call itself is a failure result. */
  ask<T>(method: ApiMethod, opts?: Record<string, unknown>): Promise<Answer<T>>;
  async ask(method: ApiMethod, opts: Record<string, unknown> = {}): Promise<object> {
    try {
      const answer = await window.api[method](this.projectId, this.repoPath, { remote: this.remote, ...opts });
      return answer ?? { error: 'Main gave no answer.', code: 'glab-failed' };
    } catch (err) {
      return { error: messageOf(err), code: 'glab-failed' };
    }
  }

  /** The entry of a map, made when first asked for. */
  slot<K, T>(map: Map<K, Entry<T>>, key: K): Entry<T> {
    let entry = map.get(key);
    if (!entry) {
      entry = newEntry<T>();
      map.set(key, entry);
    }
    return entry;
  }

  /** Read into an entry. A quiet read keeps what is shown meanwhile and its failure keeps the data. */
  async load<T>(entry: Entry<T>, quiet: boolean, call: () => Promise<Answer<T>>): Promise<Answer<T>> {
    const serial = ++entry.serial;
    if (!quiet) {
      entry.loading = true;
      entry.error = null;
      this.bump();
    }
    const answer = await call();
    if (serial !== entry.serial) return answer;
    entry.loading = false;
    entry.at = Date.now();
    if (answer.ok) {
      entry.data = answer;
      entry.error = null;
      entry.code = null;
    } else {
      entry.data = quiet ? entry.data : null;
      entry.error = answer.error ?? 'Not answered';
      entry.code = answer.code ?? null;
    }
    this.bump();
    return answer;
  }

  loadList(quiet = false): Promise<unknown> {
    return this.load(this.list, quiet, () => this.ask('getGitlabPipelines', { page: this.listPage, ...this.filters }));
  }

  loadPipeline(id: number, quiet = false): Promise<unknown> {
    return this.load(this.slot(this.pipelines, id), quiet, () => this.ask('getGitlabPipeline', { pipelineId: id }));
  }

  async loadJob(id: number, quiet = false): Promise<void> {
    const entry = this.slot(this.jobs, id);
    const was = isActive(entry.data?.job.status ?? '');
    await this.load(entry, quiet, () => this.ask('getGitlabJob', { jobId: id }));
    // The log is written out when the job ends: read it once more, now that it is over.
    if (was && entry.data && !isActive(entry.data.job.status)) await this.loadLog(id, true);
  }

  loadLog(id: number, quiet = false): Promise<unknown> {
    return this.load(this.slot(this.logs, id), quiet, () => this.ask('getGitlabJobLog', { jobId: id }));
  }

  loadCi(ref?: string): Promise<unknown> {
    return this.load(this.ci, false, () => this.ask('getGitlabCiFile', ref ? { ref } : {}));
  }

  manageKey(section: Section): string {
    const f = this.manageFilters[section];
    return `${section}|${f.page}|${f.state}|${f.environment}`;
  }

  loadManage(section: Section, quiet = false): Promise<unknown> {
    const f = this.manageFilters[section];
    return this.load(this.slot(this.manages, this.manageKey(section)), quiet, () => this.ask('getGitlabPipelinesManage', { section, ...f }));
  }

  /** The refs and variables the run form needs. */
  runForm(query: string, ref?: string): Promise<Answer<RunForm>> {
    return this.ask<RunForm>('getGitlabRunForm', { query, ...(ref ? { ref } : {}) });
  }

  /** Read what a page shows. */
  loadPage(page: Page, quiet = false): void {
    switch (page.kind) {
      case 'list':
        void this.loadList(quiet);
        break;
      case 'pipeline':
        void this.loadPipeline(page.id, quiet);
        break;
      case 'job':
        void this.loadJob(page.id, quiet);
        void this.loadLog(page.id, quiet);
        break;
      case 'ci':
        void this.loadCi();
        break;
      case 'manage':
        void this.loadManage(page.section, quiet);
        break;
    }
  }

  /** Read the first page when the view comes on screen, or the pipeline asked for from elsewhere. */
  open(): void {
    const wanted = wantedPipelines.take(this.projectId, this.repoPath);
    if (wanted) {
      void this.showWanted(wanted);
      return;
    }
    if (this.list.at === 0 && !this.list.loading) this.loadPage(this.page);
  }

  private async showWanted({ id, onGone }: WantedPipeline): Promise<void> {
    if (this.page.kind !== 'pipeline' || this.page.id !== id) this.trail.push(this.page);
    this.page = { kind: 'pipeline', id };
    await this.loadPipeline(id);
    if (this.slot(this.pipelines, id).code === 'not-found') onGone();
  }

  /** Go to a page, keeping the one left to come back to. */
  go(page: Page): void {
    this.trail.push(this.page);
    this.page = page;
    this.bump();
    this.loadPage(page);
  }

  /** The list, with the pages before it forgotten. */
  goHome(): void {
    this.trail.length = 0;
    this.page = { kind: 'list' };
    this.bump();
    this.loadPage(this.page, true);
  }

  back(): void {
    this.page = this.trail.pop() ?? { kind: 'list' };
    this.bump();
    if (this.page.kind !== 'list') this.loadPage(this.page, true);
  }

  /** The list again from its first page, or from `page`. */
  setFilters(filters: Partial<Filters>): void {
    this.filters = { ...this.filters, ...filters };
    this.listPage = 1;
    void this.loadList();
  }

  setListPage(page: number): void {
    this.listPage = Math.max(1, page);
    void this.loadList();
  }

  setManage(section: Section, filters: Partial<ManageFilters>): void {
    this.manageFilters[section] = { ...this.manageFilters[section], page: 1, ...filters };
    void this.loadManage(section);
  }

  /** The page that is shown reads again, now and a little later: a change shows on GitLab after a moment. */
  refreshSoon(): void {
    this.loadPage(this.page, true);
    for (const ms of AFTER_CHANGE_MS) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.loadPage(this.page, true);
      }, ms);
      this.timers.add(timer);
    }
  }

  setNotice(text: string | null, error = false): void {
    this.notice = text === null ? null : { text, error };
    this.bump();
  }

  openDialog(dialog: Dialog | null): void {
    this.dialog = dialog;
    this.bump();
  }

  /** One change; its words go to the notice, and the page reads again. */
  async edit(params: Record<string, unknown>): Promise<Answer<Edited>> {
    this.busy = true;
    this.bump();
    const answer = await this.ask<Edited>('editGitlabPipelines', params);
    this.busy = false;
    this.notice = answer.ok ? { text: answer.message, error: false } : { text: answer.error ?? 'Not answered', error: true };
    this.bump();
    if (answer.ok) this.refreshSoon();
    return answer;
  }

  /** A log or the artifacts of a job saved where the user says; the notice tells how it went. */
  async download(method: 'saveGitlabJobLog' | 'saveGitlabJobArtifacts', jobId: number, suggestedName: string): Promise<void> {
    const answer = await this.ask<{ path: string; message: string }>(method, { jobId, suggestedName });
    if (answer.cancelled) return;
    this.setNotice(answer.ok ? answer.message : answer.error, !answer.ok);
  }

  /** Read again what is on screen when it is time: a list every 30 s, a pipeline or a job while it goes. */
  poll(now = Date.now()): void {
    const { page } = this;
    if (page.kind === 'list') this.pollList(now);
    else if (page.kind === 'pipeline') this.pollPipeline(page.id, now);
    else if (page.kind === 'job') this.pollJob(page.id, now);
  }

  private pollList(now: number): void {
    if (!this.list.loading && now - this.list.at >= LIST_EVERY_MS) void this.loadList(true);
  }

  private pollPipeline(id: number, now: number): void {
    const entry = this.slot(this.pipelines, id);
    if (!entry.loading && isActive(entry.data?.pipeline.status ?? '') && now - entry.at >= PIPELINE_EVERY_MS) void this.loadPipeline(id, true);
  }

  private pollJob(id: number, now: number): void {
    const job = this.slot(this.jobs, id);
    if (!isActive(job.data?.job.status ?? '')) return;
    const log = this.slot(this.logs, id);
    if (!job.loading && now - job.at >= JOB_EVERY_MS) void this.loadJob(id, true);
    if (!log.loading && now - log.at >= LOG_EVERY_MS) void this.loadLog(id, true);
  }
}

const stores = new Map<string, PipelinesStore>();

/** The store of a project folder on a remote, made when first asked for. */
export function storeFor(projectId: string, repoPath: string, remote: string): PipelinesStore {
  const key = `${projectId}\u0000${repoPath}\u0000${remote}`;
  let store = stores.get(key);
  if (!store) {
    store = new PipelinesStore(projectId, repoPath, remote);
    stores.set(key, store);
  }
  return store;
}

/** Forget every store (tests). */
export function resetStores(): void {
  for (const store of stores.values()) store.dispose();
  stores.clear();
}
