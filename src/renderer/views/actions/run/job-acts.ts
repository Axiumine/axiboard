// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The clicks of the job page, by their data-act: its steps, their logs and its
// menu.
import { PICONS as MENU_ICONS } from '../../../ui/icons';
import type { Act, ActContext } from './act-context';
import { AM } from './format';
import { findJob } from './run-parts';
import type { JobInfo, MenuItem } from './types';

const shownJob = ({ store, page }: ActContext): JobInfo | null => (page.kind === 'job' ? findJob(store, page.jobId) : null);

function toggleSet(map: Map<string, Set<number>>, key: string, n: number): void {
  const set = map.get(key) || new Set<number>();
  if (set.has(n)) set.delete(n);
  else set.add(n);
  map.set(key, set);
}

function expandAll({ store, loadStepLog, repaint }: ActContext, job: JobInfo): void {
  const open = store.openSteps.get(String(job.id)) || new Set<number>();
  for (const s of job.steps) {
    open.add(s.number);
    if (s.status === 'completed') void loadStepLog(job.id, s.number);
  }
  store.openSteps.set(String(job.id), open);
  repaint();
}

/** The downloads of a job's page: the job's log, and the whole run's. */
function downloadItems({ run, page, saveLog }: ActContext, job: JobInfo): MenuItem[] {
  return [
    {
      label: 'Download log',
      disabled: AM.isActive(job.status),
      onClick: () => {
        void saveLog({ jobId: job.id, suggestedName: job.name });
      },
    },
    {
      label: 'Download log archive',
      disabled: !run || AM.isActive(run.status),
      onClick: () => {
        void saveLog({ runId: page.runId, attempt: page.attempt || null, suggestedName: `logs_${page.runId}` });
      },
    },
  ];
}

const jobMore: Act = (ctx, target) => {
  const { store, host, repaint } = ctx;
  const job = shownJob(ctx);
  if (!job) return;
  host.menu(
    [
      {
        label: store.timestamps ? 'Hide timestamps' : 'Show timestamps',
        icon: store.timestamps ? MENU_ICONS.check(12) : '',
        onClick: () => {
          store.timestamps = !store.timestamps;
          repaint();
        },
      },
      {
        label: 'Expand all steps',
        onClick: () => {
          expandAll(ctx, job);
        },
      },
      {
        label: 'Collapse all steps',
        onClick: () => {
          store.openSteps.set(String(job.id), new Set());
          repaint();
        },
      },
      { sep: true },
      ...downloadItems(ctx, job),
    ],
    target,
  );
};

const toggleStep: Act = (ctx, target) => {
  const { store, loadStepLog, repaint } = ctx;
  const job = shownJob(ctx);
  if (!job) return;
  const n = Number(target.dataset.step);
  const open = store.openSteps.get(String(job.id)) || new Set<number>();
  if (open.has(n)) open.delete(n);
  else {
    open.add(n);
    if (job.steps.find((s) => s.number === n)?.status === 'completed') void loadStepLog(job.id, n);
  }
  store.openSteps.set(String(job.id), open);
  repaint();
};

const retryStepLog: Act = ({ store, page, loadStepLog }, target) => {
  if (page.kind !== 'job') return;
  store.stepLogs.delete(`${page.jobId}/${target.dataset.step}`);
  void loadStepLog(page.jobId, Number(target.dataset.step));
};

const rerunJob: Act = ({ store, run, host }, target) => {
  const job = findJob(store, target.dataset.id);
  if (job && run) host.rerunDialog?.(run, { jobId: job.id, jobName: job.name });
};

const foldLogGroup: Act = ({ store, repaint }, target) => {
  toggleSet(store.folded, String(target.dataset.stepKey), Number(target.dataset.line));
  repaint();
};

export const JOB_ACTS: ReadonlyMap<string | undefined, Act> = new Map<string | undefined, Act>([
  ['rerun-job', rerunJob],
  ['job-more', jobMore],
  ['step-toggle', toggleStep],
  ['step-log-retry', retryStepLog],
  ['log-group', foldLogGroup],
]);
