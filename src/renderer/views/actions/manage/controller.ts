// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The management pages' state and readings, as actions-manage-view.js keeps
// them in the tab's repository data (caches, runners, deployments) and loads
// them (actLoadManagePage and what it calls). ManageView.tsx draws a snapshot;
// a new one is made wherever the legacy view repainted. The tab around it
// (shell, sidebar, polling, dialogs' refresh) reaches it through ManageHost.
import type { ReactNode } from 'react';
import { DEFAULT_COLUMNS, loadColumns, saveColumns, toggleColumn } from './pending-model';
import type { ColumnKey } from './pending-model';
import type {
  CacheOptions, CachesAnswer, DeploymentsAnswer, Entry, Failure, ManageHost, ManagePage, ManageSnapshot, PendingAnswer, RateInfo, RunnersAnswer,
} from './types';

type Answer = { ok: true; rate?: RateInfo } | Failure;

/** actApi: call a preload method; a missing one or a throw comes back as { error }. */
export async function callApi<T = Answer>(name: string, ...args: unknown[]): Promise<T> {
  const fn = (window.api as unknown as Record<string, unknown> | undefined)?.[name];
  if (typeof fn !== 'function') return { error: 'This version of Axiboard cannot do that.' } as T;
  try {
    return ((await (fn as (...a: unknown[]) => Promise<T | null | undefined>)(...args)) || { error: 'No answer from Axiboard.' }) as T;
  } catch (err) {
    return { error: err instanceof Error ? err.message || String(err) : String(err) } as T;
  }
}

function newEntry<T>(): Entry<T> {
  return { data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0 };
}

export class ManageController {
  private seq = 0;
  private dialogSeq = 0;
  private listeners = new Set<() => void>();
  private snap: ManageSnapshot;
  readonly host: ManageHost;

  constructor(host: ManageHost, page: ManagePage = 'caches') {
    this.host = host;
    this.snap = {
      page,
      caches: { opts: { ref: '', key: '', sort: 'last_accessed_at', direction: 'desc', page: 1 }, entry: newEntry() },
      runners: newEntry(),
      pending: { entry: newEntry(), columns: loadColumns() },
      deployments: { environment: null, entry: newEntry(), more: [] },
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): ManageSnapshot => this.snap;

  showDialog(node: ReactNode): void {
    this.dialogSeq += 1;
    this.set({ dialog: { key: this.dialogSeq, node } });
  }

  closeDialog(): void {
    if (this.snap.dialog) this.set({ dialog: null });
  }

  private set(next: Partial<ManageSnapshot>): void {
    this.snap = { ...this.snap, ...next };
    for (const listener of [...this.listeners]) listener();
  }

  private remoteOpts(extra: Record<string, unknown>): Record<string, unknown> {
    const remote = this.host.remote();
    return remote ? { remote, ...extra } : { ...extra };
  }

  /** Show a page (the sidebar's link) and read it: actGo's part for these pages. */
  go(page: ManagePage): void {
    this.set({ page });
    this.load(page);
  }

  /** The page the tab is on, shown without reading it (the tab reads it through its own loop); no listener is told. */
  show(page: ManagePage): void {
    if (this.snap.page !== page) this.snap = { ...this.snap, page };
  }

  /** actLoadManagePage. */
  load(page: ManagePage, opts: { quiet?: boolean } = {}): void {
    if (page === 'caches') void this.loadCaches(opts);
    else if (page === 'runners') void this.loadRunners(opts);
    else if (page === 'pending') void this.loadPending(opts);
    else if (page === 'deployments') void this.loadDeployments(opts);
  }

  /** actLoadInto: ask, keep the answer unless a newer ask began, tell the tab. */
  private async loadInto<T extends { rate?: RateInfo }>(
    get: () => Entry<T>, put: (entry: Entry<T>) => void, method: string, opts: Record<string, unknown>, quiet: boolean,
  ): Promise<Answer | null> {
    const request = ++this.seq;
    put({ ...get(), request, loading: true });
    const result = await callApi<Answer>(method, this.host.projectId, this.host.repoPath, this.remoteOpts(opts));
    if (get().request !== request) return null;
    if (result.ok) {
      put({ ...get(), loading: false, data: result as unknown as T, error: null, loadedAt: Date.now() });
      if (result.rate) this.host.setRate(result.rate);
    } else {
      const had = get().data;
      put({ ...get(), loading: false, error: result.error ?? null, errorCode: result.code || null });
      if (quiet && had) this.host.setNotice({ kind: 'error', text: result.error || '' });
    }
    this.host.loaded();
    return result;
  }

  loadCaches(opts: { quiet?: boolean } = {}): Promise<Answer | null> {
    const o = this.snap.caches.opts;
    return this.loadInto<CachesAnswer>(
      () => this.snap.caches.entry,
      entry => this.set({ caches: { ...this.snap.caches, entry } }),
      'getActionsCaches',
      { ref: o.ref ? `refs/heads/${o.ref}` : null, key: o.key || null, sort: o.sort, direction: o.direction, page: o.page },
      !!opts.quiet,
    );
  }

  loadRunners(opts: { quiet?: boolean } = {}): Promise<Answer | null> {
    return this.loadInto<RunnersAnswer>(() => this.snap.runners, runners => this.set({ runners }), 'getActionsRunners', {}, !!opts.quiet);
  }

  loadPending(opts: { quiet?: boolean } = {}): Promise<Answer | null> {
    return this.loadInto<PendingAnswer>(
      () => this.snap.pending.entry,
      entry => this.set({ pending: { ...this.snap.pending, entry } }),
      'getActionsPending',
      {},
      !!opts.quiet,
    );
  }

  /** Show or hide a column of the Pending jobs table, and keep the choice for the next visit. */
  toggleColumn(key: ColumnKey): void {
    const columns = toggleColumn(this.snap.pending.columns, key);
    saveColumns(columns);
    this.set({ pending: { ...this.snap.pending, columns } });
  }

  /** The columns the table starts with. */
  resetColumns(): void {
    const columns = [...DEFAULT_COLUMNS];
    saveColumns(columns);
    this.set({ pending: { ...this.snap.pending, columns } });
  }

  loadDeployments(opts: { quiet?: boolean } = {}): Promise<Answer | null> {
    this.set({ deployments: { ...this.snap.deployments, more: [] } });
    return this.loadInto<DeploymentsAnswer>(
      () => this.snap.deployments.entry,
      entry => this.set({ deployments: { ...this.snap.deployments, entry } }),
      'getActionsDeployments',
      { environment: this.snap.deployments.environment || null },
      !!opts.quiet,
    );
  }

  /** actLoadMoreDeployments. */
  async loadMoreDeployments(): Promise<void> {
    const d = this.snap.deployments;
    const last = d.more.length ? d.more[d.more.length - 1] : d.entry.data;
    if (!last || !last.hasNextPage) return;
    const result = await callApi<DeploymentsAnswer | Failure>(
      'getActionsDeployments', this.host.projectId, this.host.repoPath,
      this.remoteOpts({ environment: d.environment || null, after: last.endCursor }),
    );
    if (result.ok) this.set({ deployments: { ...this.snap.deployments, more: [...this.snap.deployments.more, result] } });
    else {
      this.host.setNotice({ kind: 'error', text: result.error || 'More deployments could not be read.' });
      this.set({});
    }
  }

  private setCacheOpts(change: Partial<CacheOptions>): void {
    this.set({ caches: { ...this.snap.caches, opts: { ...this.snap.caches.opts, ...change } } });
  }

  /** The key and branch filters, applied (Enter, blur, the search box's clear); false when nothing changed. */
  applyCacheFilter(key: string, ref: string): boolean {
    const o = this.snap.caches.opts;
    if (key === o.key && ref === o.ref) return false;
    this.setCacheOpts({ key, ref, page: 1 });
    void this.loadCaches();
    return true;
  }

  setCacheSort(sort: string): void {
    this.setCacheOpts({ sort, page: 1 });
    void this.loadCaches();
  }

  toggleCacheDirection(): void {
    this.setCacheOpts({ direction: this.snap.caches.opts.direction === 'desc' ? 'asc' : 'desc', page: 1 });
    void this.loadCaches();
  }

  cachePage(by: number): void {
    this.setCacheOpts({ page: Math.max(1, this.snap.caches.opts.page + by) });
    void this.loadCaches();
  }

  setEnvironment(environment: string | null): void {
    this.set({ deployments: { ...this.snap.deployments, environment } });
    void this.loadDeployments();
  }
}
