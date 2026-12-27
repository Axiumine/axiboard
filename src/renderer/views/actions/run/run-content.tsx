// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the run page or the job page shows: loading, why it could not be read, or
// the page itself.
import type * as React from 'react';
import { JobPage } from './JobPage';
import { RunPage } from './RunPage';
import { BackHead, ErrorBlock, Loading } from './run-parts';
import type { LogSearch } from './run-search';
import type { Store } from './store';
import type { Entry, RunAnswer, RunInfo, RunViewProps } from './types';

interface Content {
  readonly page: RunViewProps['page'];
  readonly host: RunViewProps['host'];
  readonly canWrite: boolean;
  readonly store: Store;
  readonly runEntry: Entry<RunAnswer> | undefined;
  readonly run: RunInfo | null;
  readonly onAct: (e: React.MouseEvent<HTMLElement>) => void;
  readonly search: LogSearch;
  readonly reloadRun: () => void;
  readonly reloadJob: (jobId: number) => void;
}

/** "Try again": the tab's own way when it has one, else the page reads itself again. */
function retryWith(host: RunViewProps['host'], reload: () => void): () => void {
  return () => {
    if (host.retry) host.retry();
    else reload();
  };
}

function runContent({ page, host, canWrite, store, runEntry, onAct, reloadRun }: Content): React.ReactElement {
  const back = (): void => {
    host.back();
  };
  if (!runEntry || (!runEntry.data && runEntry.loading))
    return (
      <>
        <BackHead title="Workflow run" onBack={back} />
        <Loading text="Reading the workflow run…" />
      </>
    );
  if (!runEntry.data)
    return (
      <>
        <BackHead title="Workflow run" onBack={back} />
        <ErrorBlock entry={runEntry} what="The workflow run" onRetry={retryWith(host, reloadRun)} />
      </>
    );
  const tab = page.kind === 'run' ? page.tab || 'summary' : 'summary';
  return <RunPage answer={runEntry.data} tab={tab} canWrite={canWrite} now={store.now} graphOpen={store.graphOpen} zoom={store.zoom} onAct={onAct} />;
}

function jobContent({ host, canWrite, store, run, onAct, search, reloadJob }: Content, jobId: number): React.ReactElement {
  const back = (): void => {
    host.back();
  };
  const jobEntry = store.jobs.get(String(jobId));
  if (!jobEntry || (!jobEntry.data && jobEntry.loading))
    return (
      <>
        <BackHead title="Job" onBack={back} />
        <Loading text="Reading the job…" />
      </>
    );
  if (!jobEntry.data)
    return (
      <>
        <BackHead title="Job" onBack={back} />
        <ErrorBlock
          entry={jobEntry}
          what="The job"
          onRetry={retryWith(host, () => {
            reloadJob(jobId);
          })}
        />
      </>
    );
  const { job } = jobEntry.data;
  return (
    <JobPage
      job={job}
      run={run}
      canWrite={canWrite}
      now={store.now}
      onAct={onAct}
      open={store.openSteps.get(String(job.id)) || new Set()}
      logs={store.stepLogs}
      folded={store.folded}
      timestamps={store.timestamps}
      search={store.logSearch}
      jobAnnotations={jobEntry.data.annotations || []}
      searchRef={search.searchRef}
      onSearchText={search.onSearchText}
      onSearchKey={search.onSearchKey}
      hitsLabel={search.hitsLabel}
    />
  );
}

export function pageContent(content: Content): React.ReactElement {
  return content.page.kind === 'run' ? runContent(content) : jobContent(content, content.page.jobId);
}
