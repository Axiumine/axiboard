// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run page and the job page of the Actions tab (actions-run-view.js) as one
// React view: it reads the run and the job with window.api, keeps what the
// legacy code kept in its repository data (steps open, logs, folded groups,
// timestamps, the log search, the graph's open nodes and zoom), and renders the
// content of #act-main. What belongs to the tab around it (the sidebar, the
// notice line, going to another page, menus, the workflow file) comes through
// `host`. Not wired yet.
import * as React from 'react';
import type { RunViewProps } from './types';
import { kept } from '../kept';
import { newStore } from './store';
import type { KeptStore, Store } from './store';
import type { ActContext } from './act-context';
import { RUN_ACTS } from './run-acts';
import { JOB_ACTS } from './job-acts';
import { pageContent } from './run-content';
import { ShownDialog, useRunDialog } from './run-dialogs';
import { runKey } from './run-parts';
import { useRunReading } from './run-reading';
import type { CallOptions, Readers } from './run-reading';
import { useRunSaves } from './run-saves';
import { useLogSearch } from './run-search';

function useRunStore(keep: Map<string, unknown> | undefined, scope: string): Store {
  const storeRef = React.useRef<KeptStore | null>(null);
  if (keep) {
    // The tab's repository data keeps the store across visits, as the legacy view kept it there.
    let held = kept(keep, 'run-store');
    if (!held || held.id !== scope) {
      held = { id: scope, store: newStore() };
      keep.set('run-store', held);
    }
    storeRef.current = held;
  } else if (!storeRef.current || storeRef.current.id !== scope) storeRef.current = { id: scope, store: newStore() };
  return storeRef.current.store;
}

/** A repaint of the page: what the legacy code did by writing innerHTML (a marked hit does not survive it). */
function useRepaint(store: Store, latest: React.RefObject<{ props: RunViewProps }>): { version: number; bump: () => void; repaint: () => void } {
  const [version, bump] = React.useReducer((n: number) => n + 1, 0);
  const alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const repaint = React.useCallback(() => {
    store.current = null;
    store.now = new Date();
    if (!alive.current) return;
    bump();
    latest.current.props.host.changed?.();
  }, [store, latest]);
  return { version, bump, repaint };
}

/** Read the page on screen: when it changes, and again, without blanking it, at each poll of the tab. */
function useReadPage(page: RunViewProps['page'], refreshToken: number, scope: string, { loadRun, loadJob }: Readers): void {
  const pageKey = page.kind === 'job' ? `job:${page.runId}:${page.jobId}:${page.attempt || ''}` : `run:${page.runId}:${page.attempt || ''}`;
  const lastToken = React.useRef(refreshToken);
  React.useEffect(() => {
    const quiet = lastToken.current !== refreshToken;
    lastToken.current = refreshToken;
    void loadRun(page.runId, page.attempt, quiet);
    if (page.kind === 'job') void loadJob(page.jobId, quiet);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again for another page (pageKey), a poll or another repository (scope), not when the readers are made anew for anything else
  }, [pageKey, refreshToken, scope]);
}

/** Run the act of the element clicked, with what the page has now. */
function runAct(target: HTMLElement, ctx: ActContext): void {
  const act = RUN_ACTS.get(target.dataset.act) ?? JOB_ACTS.get(target.dataset.act);
  act?.(ctx, target);
}

export function RunView(props: Readonly<RunViewProps>): React.ReactElement {
  const { projectId, repoPath, remote, canWrite, repo, page, host, refreshToken = 0, keep } = props;
  const scope = `${projectId}|${repoPath}|${remote || ''}`;
  const store = useRunStore(keep, scope);
  const latest = React.useRef({ props });
  latest.current = { props };
  const { version, bump, repaint } = useRepaint(store, latest);
  const { dialog, handle, close, ask, review } = useRunDialog(latest);
  const opts = React.useCallback<CallOptions>((extra) => (remote ? { remote, ...extra } : { ...extra }), [remote]);
  const readers = useRunReading({ store, projectId, repoPath, opts, repaint, keep, latest });
  useReadPage(page, refreshToken, scope, readers);
  const { saveLog, saveArtifact } = useRunSaves(projectId, repoPath, opts, host);
  const search = useLogSearch({ store, repaint, bump, version, kind: page.kind });

  const runEntry = store.runs.get(runKey(page.runId, page.attempt));
  const run = runEntry?.data?.run || null;

  const onAct = (e: React.MouseEvent<HTMLElement>): void => {
    runAct(e.currentTarget, { store, repoPath, page, host, repo, canWrite, run, entryData: runEntry?.data || null, repaint, loadStepLog: readers.loadStepLog, ask, review, saveLog, saveArtifact });
  };

  const content = pageContent({
    page,
    host,
    canWrite,
    store,
    runEntry,
    run,
    onAct,
    search,
    reloadRun: () => {
      void readers.loadRun(page.runId, page.attempt, true);
    },
    reloadJob: (jobId) => {
      void readers.loadJob(jobId, true);
    },
  });

  return (
    <>
      {content}
      {dialog ? <ShownDialog key={dialog.key} dialog={dialog} handle={handle} sending={{ projectId, repoPath, opts, host, close }} /> : null}
    </>
  );
}
