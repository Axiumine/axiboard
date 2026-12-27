// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions tab keeps beside its readings (`data.extra`), typed by its key: RunView keeps the run and job
// entries there and the run pages' store, the tab the Management pages' controller and the run pages' read token.
import type { ManageController } from './manage/controller';
import type { KeptStore } from './run/store';
import type { Entry, JobAnswer, RunAnswer } from './run/types';
import type { RepoData, Run } from './tab/types';

/** Whether a key is a run's entry. */
const isRunKey = (key: string): key is `run:${string}` => key.startsWith('run:');

function kept(extra: Map<string, unknown>, key: `run:${string}`): Entry<RunAnswer> | undefined;
function kept(extra: Map<string, unknown>, key: `job:${string}`): Entry<JobAnswer> | undefined;
function kept(extra: Map<string, unknown>, key: 'manage'): ManageController | undefined;
function kept(extra: Map<string, unknown>, key: 'run-token'): number | undefined;
function kept(extra: Map<string, unknown>, key: 'run-store'): KeptStore | undefined;
function kept(extra: Map<string, unknown>, key: string): unknown {
  return extra.get(key);
}

/** The run with this id among the runs read for the page. */
function listedRun(data: RepoData, id: string | undefined): Run | undefined {
  for (const entry of data.runs.values()) {
    const run = (entry.data?.runs || []).find((r) => String(r.id) === String(id));
    if (run) return run;
  }
  return undefined;
}

/** The run with this id among the runs the run pages keep. */
function keptRun(data: RepoData, id: string | undefined): Run | undefined {
  for (const key of data.extra.keys()) {
    const run = isRunKey(key) ? kept(data.extra, key)?.data?.run : undefined;
    if (run && String(run.id) === String(id)) return run;
  }
  return undefined;
}

/** The run with this id among the runs read for the page and the runs the run pages keep. */
function findRun(data: RepoData, id: string | undefined): Run | null {
  return listedRun(data, id) ?? keptRun(data, id) ?? null;
}

export { findRun, isRunKey, kept };
