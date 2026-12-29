// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the "…" of a run offers, each asked in the phone app's words when it cannot be undone.
import { RUN_MENU_LABELS, runMenu, type RunMenuKey } from '@axiboard/shared/actions-screen-model';
import { isActive } from '@axiboard/shared/actions-model';
import type { Run } from '@axiboard/shared/remote/dto-actions';
import { menu, type MenuEntry } from '../forges/dialogs';
import { askedEdit, type ActionsContext } from './actions-data';

export interface RunPlaces {
  /** The workflow file of the run, at its commit. */
  readonly file: (path: string, ref: string) => void;
}

const DELETE_RUN = 'Are you sure you want to permanently delete this workflow run? This cannot be undone.';

const nameOf = (run: Run): string => `${run.workflow} #${run.number}`;

const everyJob = (run: Run): string => `${nameOf(run)}: every job runs again, with the run's commit and ref.`;

const copyAddress = (context: ActionsContext, run: Run): boolean => context.copy(run.url);

const RUNS: Record<RunMenuKey, (context: ActionsContext, run: Run, places: RunPlaces) => unknown> = {
  'view-file': (_context, run, places) => places.file(run.path, run.sha),
  cancel: (context, run) => askedEdit(context, { title: 'Cancel workflow', text: `Cancel ${nameOf(run)}?`, yes: 'Cancel run' }, { kind: 'cancel', runId: run.id }),
  rerun: (context, run) => askedEdit(context, { title: 'Re-run all jobs', text: everyJob(run), yes: 'Re-run jobs' }, { kind: 'rerun', runId: run.id }),
  'rerun-failed': (context, run) => askedEdit(context, { title: 'Re-run failed jobs', text: `${nameOf(run)}: the failed jobs and those that need them run again.`, yes: 'Re-run jobs' }, { kind: 'rerun', runId: run.id, failedOnly: true }),
  approve: (context, run) => askedEdit(context, { title: 'Approve and run', text: `Run the workflows of this fork's pull request?`, yes: 'Approve and run' }, { kind: 'approve-fork', runId: run.id }),
  web: copyAddress,
  browser: copyAddress,
  delete: (context, run) => askedEdit(context, { title: 'Delete workflow run?', text: DELETE_RUN, yes: 'Delete' }, { kind: 'delete-run', runId: run.id }),
};

/** A terminal has no browser: both ways to GitHub are the address, copied. */
const offered = (run: Run, canWrite: boolean): RunMenuKey[] => runMenu(run, canWrite).filter((key) => key !== 'web');

const labelOf = (key: RunMenuKey): string => (key === 'browser' ? 'Copy the address' : RUN_MENU_LABELS[key]);

/** What only the run's own page offers: debug logging, force cancel and the logs. */
function pageEntries(context: ActionsContext, run: Run): MenuEntry[] {
  if (isActive(run.status)) {
    const text = 'Force cancel stops the run even past steps that run always(). Use it when Cancel does not stop it.';
    return [{ title: 'Force cancel workflow', run: () => askedEdit(context, { title: 'Force cancel?', text, yes: 'Force cancel' }, { kind: 'force-cancel', runId: run.id }) }];
  }
  return [
    { title: 'Re-run all jobs with debug logging', run: () => askedEdit(context, { title: 'Re-run all jobs with debug logging', text: everyJob(run), yes: 'Re-run jobs' }, { kind: 'rerun', runId: run.id, debug: true }) },
    { title: 'Delete all logs', run: () => askedEdit(context, { title: 'Delete all logs?', text: 'Every log of this run is deleted on GitHub. This cannot be undone.', yes: 'Delete logs' }, { kind: 'delete-logs', runId: run.id }) },
  ];
}

export interface RunMenu {
  readonly canWrite: boolean;
  readonly places: RunPlaces;
  /** On the run's page, where there is more to offer. */
  readonly onPage?: boolean;
  readonly more?: readonly MenuEntry[];
}

export function runActions(context: ActionsContext, run: Run, { canWrite, places, onPage = false, more = [] }: RunMenu): Promise<void> {
  const entries = offered(run, canWrite).map((key) => ({ title: labelOf(key), run: () => RUNS[key](context, run, places) }));
  return menu(context.dialogs, nameOf(run), [...entries, ...(onPage && canWrite ? pageEntries(context, run) : []), ...more]);
}
