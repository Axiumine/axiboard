// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Worker } from 'node:worker_threads';
import type { MaintenanceJob, MaintenanceResult } from './maintenance/jobs';

/** What a job asks the index-sessions worker to do. */
interface JobArgs {
  force?: boolean;
  folders?: string[];
  harnessId?: string;
  /** Read the actions in the transcripts for a while (activity/scan.ts): of what the passes before found, or of everything. */
  activity?: 'found' | 'all';
  /** Work on the database itself (maintenance/jobs.ts). */
  maintain?: MaintenanceJob;
}

/** The worker's answer to a job (index-sessions.js posts { type: 'done', ...result }). */
interface IndexResult {
  error?: string;
  changed?: boolean;
  count?: number;
  /** After a turn of reading the actions: the transcripts read, and those left for the next turns. */
  activity?: { read: number; left: number };
  /** What came of the work on the database. */
  maintained?: MaintenanceResult;
  [field: string]: unknown;
}

type WorkerMessage = { type: 'progress'; text: string } | ({ type: 'done' } & IndexResult) | { type: string; [field: string]: unknown };

interface Job {
  key: string;
  args: JobArgs;
  resolve: (result: IndexResult) => void;
  promise: Promise<IndexResult>;
  /** The last step it reported. */
  step?: string;
  /** Whether its steps go to the status bar: from the start for the first pass, after LONG_JOB_MS for any other job. */
  speaks?: boolean;
  /** Whether the status bar has shown a step of it, and so waits for its end. */
  shown?: boolean;
}

type StatusState = 'active' | 'done' | 'error';

interface SessionIndexerOptions {
  projectsDir: string;
  onStatus?: (text: string, state: StatusState) => void;
  onChanged?: () => void;
  /** After each turn of reading the actions; without it they are not read. */
  onActivity?: (progress: { read: number; left: number }) => void;
  onError?: (err: unknown) => void;
  /** How long a job may go without a sign of life before its worker is ended. */
  silenceLimitMs?: number;
  /** The pause before a worker is started again after it failed once; it doubles with each failure in a row. */
  restartPauseMs?: number;
}

/**
 * How long a job may go without a sign of life: a progress message, or the
 * worker's heartbeat (index-sessions.ts), which comes while its event loop
 * turns. A first index of thousands of sessions takes long, but never goes
 * this long without either.
 */
const SILENCE_LIMIT_MS = 5 * 60 * 1000;
const RESTART_PAUSE_MS = 1000;
const RESTART_PAUSE_MAX_MS = 30 * 1000;
/**
 * A running session writes its transcript every few seconds, and each write has its folder read again, in some
 * hundredths of a second. The status bar says nothing of that: only of a job that takes this long.
 */
const LONG_JOB_MS = 2000;
/** How long a failure stays in the status bar, at least, before a job that goes well clears it. */
const FAILURE_SHOWN_MS = 30 * 1000;

// One worker and one serialized queue for startup, reconciliation, title changes,
// and filesystem events. Completion means the writes are committed, not merely
// that the first cache row exists. Only status/counts travel over this channel.
class SessionIndexer {
  options: { projectsDir: string };
  onStatus: (text: string, state: StatusState) => void;
  onChanged: () => void;
  onActivity: SessionIndexerOptions['onActivity'];
  onError: (err: unknown) => void;
  silenceLimitMs: number;
  restartPauseMs: number;
  pending: Map<string, Job>;
  current: Job | null;
  worker: Worker | null;
  initialComplete: boolean;
  /** Workers that failed one after the other, with no job answered in between. */
  failures: number;
  /** A worker is not started before this time (ms since the epoch). */
  pausedUntil: number;
  /** When the failure that the status bar shows happened (ms since the epoch); 0 without one. */
  failedAt: number;
  watchdog: ReturnType<typeof setTimeout> | null;
  resumeTimer: ReturnType<typeof setTimeout> | null;

  constructor({ projectsDir, onStatus = () => {}, onChanged = () => {}, onActivity, onError = console.error, silenceLimitMs = SILENCE_LIMIT_MS, restartPauseMs = RESTART_PAUSE_MS }: SessionIndexerOptions) {
    this.options = { projectsDir };
    this.onStatus = onStatus;
    this.onChanged = onChanged;
    this.onActivity = onActivity;
    this.onError = onError;
    this.silenceLimitMs = silenceLimitMs;
    this.restartPauseMs = restartPauseMs;
    this.pending = new Map();
    this.current = null;
    this.worker = null;
    this.initialComplete = false;
    this.failures = 0;
    this.pausedUntil = 0;
    this.failedAt = 0;
    this.watchdog = null;
    this.resumeTimer = null;
  }

  populate(): Promise<IndexResult> {
    if (this.current?.key === 'populate') return this.current.promise;
    return this.enqueue('populate', { force: true });
  }
  reconcile(): Promise<IndexResult> {
    // A full pass already covers this request. Watcher events still queue a
    // follow-up folder refresh, including changes to folders already scanned.
    if (this.current?.key === 'populate' || this.current?.key === 'reconcile') return this.current.promise;
    const populate = this.pending.get('populate');
    if (populate) return populate.promise;
    return this.enqueue('reconcile', {});
  }
  folder(folder: string): Promise<IndexResult> {
    return this.enqueue(`folder:${folder}`, { folders: [folder] });
  }
  titles(harnessId: string): Promise<IndexResult> {
    return this.enqueue(`titles:${harnessId}`, { harnessId });
  }
  /** Reads the actions in the transcripts, those of every session when `scope` is 'all'. The lists of sessions come first, always. */
  activity(scope: 'found' | 'all' = 'found'): Promise<IndexResult> {
    return this.enqueue(`activity:${scope}`, { activity: scope });
  }

  /** Does some work on the database, between the other jobs. */
  async maintain(job: MaintenanceJob): Promise<MaintenanceResult> {
    const { maintained, error } = await this.enqueue(`maintain:${JSON.stringify(job)}`, { maintain: job });
    return maintained ?? { error: String(error) };
  }

  enqueue(key: string, args: JobArgs): Promise<IndexResult> {
    const queued = this.pending.get(key);
    if (queued) return queued.promise;
    let resolve!: (result: IndexResult) => void;
    const promise = new Promise<IndexResult>((r) => {
      resolve = r;
    });
    this.pending.set(key, { key, args, resolve, promise });
    this.start();
    return promise;
  }

  start(): void {
    const job = this.next();
    if (this.current || !job) return;
    const wait = this.pausedUntil - Date.now();
    if (wait > 0) {
      this.resumeAfter(wait);
      return;
    }
    this.current = job;
    this.pending.delete(this.current.key);
    const worker = this.worker ?? this.spawn();
    this.introduce(job);
    this.watch();
    worker.postMessage(this.current.args);
  }

  /** A full pass and the first one speak from their start; any other job only once it has taken long. */
  introduce(job: Job): void {
    const full = job.key === 'populate';
    job.speaks = full || (job.key === 'reconcile' && !this.initialComplete);
    if (full) this.showStep(job, 'Indexing sessions…');
    if (job.speaks) return;
    setTimeout(() => {
      if (this.current !== job) return;
      job.speaks = true;
      if (job.step) this.showStep(job, job.step);
    }, LONG_JOB_MS).unref();
  }

  showStep(job: Job, step: string): void {
    job.shown = true;
    this.tell(() => this.onStatus(step, 'active'));
  }

  showFailure(what: string): void {
    this.failedAt = Date.now();
    this.tell(() => this.onStatus(`Indexing failed: ${what}`, 'error'));
  }

  /** The end of a job that went well: told when its steps were, or it clears a failure that has been shown long enough. */
  showEnd(job: Job, count: number | undefined): void {
    if (!job.shown && (!this.failedAt || Date.now() - this.failedAt < FAILURE_SHOWN_MS)) return;
    this.failedAt = 0;
    const text = count ? `Indexed ${count} session${count === 1 ? '' : 's'}` : 'Sessions up to date';
    this.tell(() => this.onStatus(job.shown ? text : '', 'done'));
  }

  /** The job that waits the longest; the reading of the actions only when nothing else does. */
  next(): Job | undefined {
    const waiting = [...this.pending.values()];
    return waiting.find((job) => !job.args.activity) ?? waiting[0];
  }

  /** Waits for the pause after a failure to end, then starts what has queued up meanwhile. */
  resumeAfter(wait: number): void {
    if (this.resumeTimer) return;
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      this.start();
    }, wait);
    this.resumeTimer.unref();
  }

  spawn(): Worker {
    const worker = new Worker((require('./app-paths') as typeof import('./app-paths')).worker('index-sessions'), {
      workerData: this.options,
    });
    this.worker = worker;
    worker.on('message', (message: WorkerMessage) => {
      if (this.worker === worker) this.receive(message);
    });
    worker.on('error', (err: Error) => {
      if (this.worker === worker) this.fail(err);
    });
    worker.on('exit', (code: number) => {
      if (this.worker === worker) this.fail(new Error(`Indexing worker exited (${code})`));
    });
    worker.unref();
    return worker;
  }

  receive(message: WorkerMessage): void {
    this.watch();
    if (message.type === 'progress') {
      const { current: job } = this;
      if (!job) return;
      job.step = String(message.text);
      if (job.speaks) this.showStep(job, job.step);
      return;
    }
    if (message.type === 'done' && this.current) this.finish(this.current, message as { type: string } & IndexResult);
  }

  finish(job: Job, msg: IndexResult): void {
    this.current = null;
    this.watch();
    this.failures = 0;
    // The end of the first pass has the lists read again even when it found nothing: they waited for it.
    const first = this.endsFirstPass(job, msg);
    if (msg.error) this.tell(() => this.onError(msg.error));
    else if (msg.changed || first) this.tell(() => this.onChanged());
    if (msg.error) this.showFailure(msg.error);
    else this.showEnd(job, msg.count);
    job.resolve(msg);
    this.readActions(job, msg);
    this.start();
  }

  /** The actions are read after the sessions, a turn at a time behind the other jobs, until none is left. */
  readActions(job: Job, msg: IndexResult): void {
    const { onActivity } = this;
    if (!onActivity || msg.error || job.args.harnessId || job.args.maintain) return;
    const { activity } = msg;
    if (activity) this.tell(() => onActivity(activity));
    if (!activity || activity.left > 0) void this.activity();
  }

  /** Whether the job ends the first full pass (a populate or a reconcile that did not fail), which is then over. */
  endsFirstPass(job: Job, msg: IndexResult): boolean {
    if (this.initialComplete || msg.error || (job.key !== 'populate' && job.key !== 'reconcile')) return false;
    this.initialComplete = true;
    return true;
  }

  /** Any callback may throw: the job is still settled and the next one still starts. */
  tell(callback: () => void): void {
    try {
      callback();
    } catch (err) {
      console.error('[session-indexer] a callback failed', err);
    }
  }

  /** The job that runs has until the limit to show a sign of life again. */
  watch(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    const { current: job, worker } = this;
    if (!job || !worker) return;
    this.watchdog = setTimeout(() => this.stall(job, worker), this.silenceLimitMs);
    this.watchdog.unref();
  }

  /** A worker that says nothing for the limit is hung: it is ended, its job fails, and the next job gets a new worker. */
  stall(job: Job, worker: Worker): void {
    const err = new Error('Indexing stopped answering');
    this.watchdog = null;
    this.worker = null;
    this.current = null;
    void worker.terminate();
    this.noteFailure();
    this.tell(() => this.onError(err));
    this.showFailure(err.message);
    job.resolve({ error: err.message });
    this.start();
  }

  /** The pause before the next worker doubles with each failure in a row, so one that dies at once is not started again and again. */
  noteFailure(): void {
    this.failures++;
    this.pausedUntil = Date.now() + Math.min(RESTART_PAUSE_MAX_MS, this.restartPauseMs * 2 ** (this.failures - 1));
  }

  fail(err: Error): void {
    this.worker = null;
    this.watch();
    this.noteFailure();
    this.tell(() => this.onError(err));
    this.showFailure(err.message);
    // Never fall back to synchronous transcript parsing on the UI thread.
    for (const job of [this.current, ...this.pending.values()]) job?.resolve({ error: err.message });
    this.current = null;
    this.pending.clear();
  }

  async close(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    this.watch();
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    for (const job of [this.current, ...this.pending.values()]) job?.resolve({ error: 'Indexer closed' });
    this.current = null;
    this.pending.clear();
    if (worker) await worker.terminate();
  }
}

export { SessionIndexer };
