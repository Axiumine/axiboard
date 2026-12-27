// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the run page and the job page read from main: a run, a job and a step's
// log, each kept in the page's store and drawn again when it lands.
import * as React from 'react';
import { actApi } from './act-api';
import type { Answer } from './act-api';
import { dropOldest, entryFor } from './store';
import type { Store } from './store';
import { runKey } from './run-parts';
import type { Entry, JobAnswer, JobInfo, Rate, RunAnswer, RunViewProps, StepInfo, StepLogAnswer } from './types';

/** The options of a call of main: the remote whose workflows are shown, when one was chosen. */
export type CallOptions = (extra: Record<string, unknown>) => Record<string, unknown>;

interface Reading {
  readonly store: Store;
  readonly projectId: string;
  readonly repoPath: string;
  readonly opts: CallOptions;
  readonly repaint: () => void;
  readonly keep: Map<string, unknown> | undefined;
  readonly latest: React.RefObject<{ props: RunViewProps }>;
}

export interface Readers {
  readonly loadStepLog: (jobId: number, step: number) => Promise<void>;
  readonly loadRun: (runId: number, attempt: number | null, quiet: boolean) => Promise<void>;
  readonly loadJob: (jobId: number, quiet: boolean) => Promise<void>;
}

/** Whether a step opens by itself: at first the failed and the running ones, later one that starts running. */
function opensNow(step: StepInfo, was: StepInfo | undefined, first: boolean): boolean {
  if (first) return step.conclusion === 'failure' || step.status === 'in_progress';
  return step.status === 'in_progress' && !!was && was.status !== 'in_progress';
}

/** Whether an open step's log is to be read: it has just finished, or was never read. */
function needsLog(step: StepInfo, was: StepInfo | undefined, read: boolean): boolean {
  return step.status === 'completed' && (was?.status !== 'completed' || !read);
}

function useStepLogs({ store, projectId, repoPath, opts, repaint }: Reading): Pick<Readers, 'loadStepLog'> & { openStepsOf: (job: JobInfo, before: JobInfo | null) => void } {
  const loadStepLog = React.useCallback(
    async (jobId: number, step: number) => {
      const key = `${jobId}/${step}`;
      const held = store.stepLogs.get(key);
      if (held && ('loading' in held || 'text' in held)) return;
      store.stepLogs.set(key, { loading: true });
      repaint();
      const result = await actApi<StepLogAnswer & { text: string }>('getActionsStepLog', projectId, repoPath, opts({ jobId, step }));
      store.stepLogs.set(key, result.ok ? { text: result.text, truncated: !!result.truncated } : { error: result.error, pending: !!result.pending });
      dropOldest(store.stepLogs, 200);
      repaint();
    },
    [store, projectId, repoPath, opts, repaint],
  );

  /** The steps a job opens on, as GitHub does: the failed ones, and the one running now. */
  const openStepsOf = React.useCallback(
    (job: JobInfo, before: JobInfo | null) => {
      const key = String(job.id);
      const first = !store.openSteps.has(key);
      const open = store.openSteps.get(key) ?? new Set<number>();
      store.openSteps.set(key, open);
      for (const step of job.steps) {
        const was = before?.steps.find((s) => s.number === step.number);
        if (opensNow(step, was, first)) open.add(step.number);
        if (open.has(step.number) && needsLog(step, was, store.stepLogs.has(`${key}/${step.number}`))) void loadStepLog(job.id, step.number);
      }
    },
    [store, loadStepLog],
  );

  return { loadStepLog, openStepsOf };
}

/** Keep an answer, or why there is none, in the entry it was asked for. */
function settle<T>(e: Entry<T>, result: Answer<T>): void {
  e.loading = false;
  if (result.ok) {
    e.data = result;
    e.error = null;
  } else {
    e.error = result.error ?? null;
    e.errorCode = result.code || null;
  }
}

function tellRate(host: RunViewProps['host'], rate: Rate | undefined): void {
  if (rate) host.rate?.(rate);
}

/** What the tab hears of a run read: the budget left, or why a quiet read failed. */
function tellRunRead(host: RunViewProps['host'], result: Answer<RunAnswer>, quietly: boolean): void {
  if (result.ok) tellRate(host, result.rate);
  else if (quietly) host.notice({ kind: 'error', text: result.error || '' });
}

function useLoadRun({ store, projectId, repoPath, opts, repaint, keep, latest }: Reading): Readers['loadRun'] {
  return React.useCallback(
    async (runId: number, attempt: number | null, quiet: boolean) => {
      const e = entryFor(store.runs, runKey(runId, attempt), keep, 'run');
      const request = ++store.seq;
      e.request = request;
      e.loading = true;
      if (!quiet && !e.data) repaint();
      const result = await actApi<RunAnswer>('getActionsRun', projectId, repoPath, opts({ runId, attempt: attempt || null }));
      if (e.request !== request) return;
      settle(e, result);
      tellRunRead(latest.current.props.host, result, quiet && !!e.data);
      dropOldest(store.runs, 30, keep, 'run');
      repaint();
      latest.current.props.host.loaded?.('run', result.ok ? result : null);
    },
    [store, projectId, repoPath, opts, repaint, keep, latest],
  );
}

function useLoadJob({ store, projectId, repoPath, opts, repaint, keep, latest }: Reading, openStepsOf: (job: JobInfo, before: JobInfo | null) => void): Readers['loadJob'] {
  return React.useCallback(
    async (jobId: number, quiet: boolean) => {
      const e = entryFor(store.jobs, String(jobId), keep, 'job');
      const request = ++store.seq;
      e.request = request;
      e.loading = true;
      if (!quiet && !e.data) repaint();
      const result = await actApi<JobAnswer>('getActionsJob', projectId, repoPath, opts({ jobId }));
      if (e.request !== request) return;
      const before = e.data?.job || null;
      settle(e, result);
      if (result.ok) tellRate(latest.current.props.host, result.rate);
      dropOldest(store.jobs, 40, keep, 'job');
      if (result.ok) openStepsOf(result.job, before);
      repaint();
      latest.current.props.host.loaded?.('job', result.ok ? result : null);
    },
    [store, projectId, repoPath, opts, repaint, openStepsOf, keep, latest],
  );
}

export function useRunReading(reading: Reading): Readers {
  const { loadStepLog, openStepsOf } = useStepLogs(reading);
  const loadRun = useLoadRun(reading);
  const loadJob = useLoadJob(reading, openStepsOf);
  return { loadStepLog, loadRun, loadJob };
}
