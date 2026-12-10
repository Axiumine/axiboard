// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Worker } from 'node:worker_threads';

/** What a job asks the index-sessions worker to do. */
interface JobArgs {
  force?: boolean;
  folders?: string[];
  harnessId?: string;
}

/** The worker's answer to a job (index-sessions.js posts { type: 'done', ...result }). */
interface IndexResult {
  error?: string;
  changed?: boolean;
  count?: number;
  [field: string]: unknown;
}

type WorkerMessage =
  | { type: 'progress'; text: string }
  | ({ type: 'done' } & IndexResult)
  | { type: string; [field: string]: unknown };

interface Job {
  key: string;
  args: JobArgs;
  resolve: (result: IndexResult) => void;
  promise: Promise<IndexResult>;
  reportedProgress?: boolean;
}

type StatusState = 'active' | 'done' | 'error';

interface SessionIndexerOptions {
  projectsDir: string;
  onStatus?: (text: string, state: StatusState) => void;
  onChanged?: () => void;
  onError?: (err: unknown) => void;
}

// One worker and one serialized queue for startup, reconciliation, title changes,
// and filesystem events. Completion means the writes are committed, not merely
// that the first cache row exists. Only status/counts travel over this channel.
class SessionIndexer {
  options: { projectsDir: string };
  onStatus: (text: string, state: StatusState) => void;
  onChanged: () => void;
  onError: (err: unknown) => void;
  pending: Map<string, Job>;
  current: Job | null;
  worker: Worker | null;
  initialComplete: boolean;

  constructor({ projectsDir, onStatus = () => {}, onChanged = () => {}, onError = console.error }: SessionIndexerOptions) {
    this.options = { projectsDir };
    this.onStatus = onStatus;
    this.onChanged = onChanged;
    this.onError = onError;
    this.pending = new Map();
    this.current = null;
    this.worker = null;
    this.initialComplete = false;
  }

  populate(): Promise<IndexResult> {
    if (this.current?.key === 'populate') return this.current.promise;
    return this.enqueue('populate', { force: true });
  }
  reconcile(): Promise<IndexResult> {
    // A full pass already covers this request. Watcher events still queue a
    // follow-up folder refresh, including changes to folders already scanned.
    if (this.current?.key === 'populate' || this.current?.key === 'reconcile') return this.current.promise;
    if (this.pending.has('populate')) return this.pending.get('populate')!.promise;
    return this.enqueue('reconcile', {});
  }
  folder(folder: string): Promise<IndexResult> { return this.enqueue(`folder:${folder}`, { folders: [folder] }); }
  titles(harnessId: string): Promise<IndexResult> { return this.enqueue(`titles:${harnessId}`, { harnessId }); }

  enqueue(key: string, args: JobArgs): Promise<IndexResult> {
    if (this.pending.has(key)) return this.pending.get(key)!.promise;
    let resolve!: (result: IndexResult) => void;
    const promise = new Promise<IndexResult>(r => { resolve = r; });
    this.pending.set(key, { key, args, resolve, promise });
    this.start();
    return promise;
  }

  start(): void {
    if (this.current || !this.pending.size) return;
    this.current = this.pending.values().next().value as Job;
    this.pending.delete(this.current.key);
    if (!this.worker) {
      this.worker = new Worker((require('./app-paths') as typeof import('./app-paths')).worker('index-sessions'), {
        workerData: this.options,
      });
      const worker = this.worker;
      this.worker.on('message', (message: WorkerMessage) => {
        if (this.worker !== worker) return;
        if (message.type === 'progress') {
          if (this.current) this.current.reportedProgress = true;
          this.onStatus((message as { text: string }).text, 'active');
          return;
        }
        const msg = message as { type: string } & IndexResult;
        if (msg.type !== 'done' || !this.current) return;
        const job = this.current;
        this.current = null;
        if (!msg.error && (job.key === 'populate' || job.key === 'reconcile')) this.initialComplete = true;
        if (msg.error) this.onError(msg.error);
        else if (msg.changed) this.onChanged();
        if (msg.error || msg.changed || job.reportedProgress || job.key === 'populate') {
          this.onStatus(msg.error ? `Indexing failed: ${msg.error}`
            : msg.count ? `Indexed ${msg.count} sessions` : 'Sessions up to date', msg.error ? 'error' : 'done');
        }
        job.resolve(msg);
        this.start();
      });
      this.worker.on('error', (err: Error) => { if (this.worker === worker) this.fail(err); });
      this.worker.on('exit', (code: number) => {
        if (this.worker === worker) this.fail(new Error(`Indexing worker exited (${code})`));
      });
      this.worker.unref();
    }
    if (this.current.key === 'populate') this.onStatus('Indexing sessions…', 'active');
    this.worker!.postMessage(this.current.args);
  }

  fail(err: Error): void {
    this.worker = null;
    this.onError(err);
    this.onStatus(`Indexing failed: ${err.message}`, 'error');
    // Never fall back to synchronous transcript parsing on the UI thread.
    for (const job of [this.current, ...this.pending.values()]) job?.resolve({ error: err.message });
    this.current = null;
    this.pending.clear();
  }

  async close(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    for (const job of [this.current, ...this.pending.values()]) job?.resolve({ error: 'Indexer closed' });
    this.current = null;
    this.pending.clear();
    if (worker) await worker.terminate();
  }
}

const api = { SessionIndexer };
module.exports = api;
