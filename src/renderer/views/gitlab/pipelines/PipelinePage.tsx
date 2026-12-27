// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline's page: what it is and who started it, its stages with the job of each (a bridge job shows the pipeline
// it started), the summary of its tests, the variables it ran with, and the buttons that retry, cancel or delete it.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { relative } from '../../actions/run/format';
import { isActive, isFinished, plural, refOf, seconds, shortSha, sourceWords, stateOf, titleOf, took } from './format';
import { Dotted, ErrorBlock, Loading, OpenOnGitlab, PICONS, PageHead, Status, Who, openOutside } from './parts';
import type { PipelinesStore } from './store';
import type { Downstream, Job, PipelineDetail, PipelineVariable, Stage, TestSummary } from './types';

/** The buttons of a job's card: play a manual job, run a finished one again. */
function CardActions({ job, store }: Readonly<{ job: Job; store: PipelinesStore }>): ReactElement | null {
  const edit = (kind: string): void => {
    void store.edit({ kind, jobId: job.id });
  };
  if (job.status === 'manual' || job.status === 'scheduled') {
    return (
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="play-job" title="Run this job" aria-label={`Run ${job.name}`} disabled={store.busy} onClick={() => edit('play-job')}>
        {PICONS.refresh(11)}
      </button>
    );
  }
  if (isFinished(job.status) && !job.downstream) {
    return (
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="retry-job" title="Run this job again" aria-label={`Run ${job.name} again`} disabled={store.busy} onClick={() => edit('retry-job')}>
        {PICONS.refresh(11)}
      </button>
    );
  }
  return null;
}

/** The name of a bridge job, which opens the pipeline it started: here when it is of this project, on GitLab when not. */
function DownstreamLink({ job, downstream, projectId, store }: Readonly<{ job: Job; downstream: Downstream; projectId: number | null; store: PipelinesStore }>): ReactElement {
  const open = (): void => {
    if (isHere(downstream, projectId)) store.go({ kind: 'pipeline', id: downstream.id });
    else openOutside(downstream.webUrl);
  };
  return (
    <button type="button" className="act-link act-node-name" data-act="open-downstream" title={`Open the pipeline ${job.name} started`} onClick={open}>
      {job.name}
    </button>
  );
}

const isHere = (downstream: Downstream, projectId: number | null): boolean => downstream.projectId === null || downstream.projectId === projectId;

/** The card of a job in its stage; a bridge job names the pipeline it started and opens it. */
function JobCard({ job, store, projectId, now }: Readonly<{ job: Job; store: PipelinesStore; projectId: number | null; now: Date }>): ReactElement {
  const { downstream } = job;
  return (
    <div className="act-node" role="group" aria-label={`${job.name}: ${stateOf(job.status, job.allowFailure).a11y}`} data-job={job.id}>
      <Status status={job.status} allowFailure={job.allowFailure} size={13} />
      {downstream ? (
        <DownstreamLink job={job} downstream={downstream} projectId={projectId} store={store} />
      ) : (
        <button type="button" className="act-link act-node-name" data-act="open-job" title={job.name} onClick={() => store.go({ kind: 'job', id: job.id })}>
          {job.name}
        </button>
      )}
      <span className="act-node-time">{took(job, now)}</span>
      <CardActions job={job} store={store} />
      {downstream ? (
        <div className="act-node-sub">
          Downstream pipeline #{downstream.id}: {stateOf(downstream.status).label.toLowerCase()}
          {isHere(downstream, projectId) ? '' : ' (another project)'}
        </div>
      ) : null}
    </div>
  );
}

function StageColumn({ stage, store, projectId, now }: Readonly<{ stage: Stage; store: PipelinesStore; projectId: number | null; now: Date }>): ReactElement {
  return (
    <div className="act-graph-col" data-stage={stage.name}>
      <div className="act-graph-col-head">
        <Status status={stage.status} size={12} /> {stage.name}
      </div>
      {stage.jobs.map((job) => (
        <JobCard key={job.id} job={job} store={store} projectId={projectId} now={now} />
      ))}
    </div>
  );
}

function Summary({ summary }: Readonly<{ summary: TestSummary }>): ReactElement {
  return (
    <div className="act-section" data-section="tests">
      <div className="act-section-head">
        <h3>Test summary</h3>
        <span className="act-subtle">
          {plural(summary.total, 'test')}
          {summary.time === null ? '' : ` in ${seconds(summary.time)}`}
        </span>
      </div>
      <div className="act-summary-box">
        <div>
          <div className="act-k">Passed</div>
          <div className="act-v">{summary.success}</div>
        </div>
        <div>
          <div className="act-k">Failed</div>
          <div className="act-v">{summary.failed}</div>
        </div>
        <div>
          <div className="act-k">Skipped</div>
          <div className="act-v">{summary.skipped}</div>
        </div>
        <div>
          <div className="act-k">Errors</div>
          <div className="act-v">{summary.error}</div>
        </div>
      </div>
    </div>
  );
}

/** The variables the pipeline ran with: the names, and the values GitLab lets be shown once the user asks. */
function Variables({ variables }: Readonly<{ variables: PipelineVariable[] }>): ReactElement {
  const [shown, setShown] = useState(false);
  return (
    <div className="act-section" data-section="variables">
      <div className="act-section-head">
        <h3>Variables</h3>
        <button type="button" className="act-link" data-act="reveal-variables" onClick={() => setShown(!shown)}>
          {shown ? 'Hide values' : 'Show values'}
        </button>
      </div>
      <div className="act-table act-variables">
        {variables.map((variable) => (
          <div key={variable.key} className="act-tr">
            <span className="act-mono">{variable.key}</span>
            <span className="act-subtle">{variable.type === 'file' ? 'file' : 'variable'}</span>
            <span className="act-mono act-break">{shown ? (variable.value ?? 'hidden: the project keeps it secret') : '••••••'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Actions({ detail, store }: Readonly<{ detail: PipelineDetail; store: PipelinesStore }>): ReactElement {
  const { pipeline, stages } = detail;
  const id = pipeline.id;
  const edit = (kind: string): void => {
    void store.edit({ kind, pipelineId: id });
  };
  const failed = stages.some((stage) => stage.jobs.some((job) => job.status === 'failed' && !job.allowFailure));
  const confirmDelete = (): void =>
    store.openDialog({
      kind: 'confirm',
      title: 'Delete pipeline?',
      body: `Are you sure you want to permanently delete pipeline #${pipeline.iid ?? id}, with its jobs, logs and artifacts? This cannot be undone.`,
      primaryLabel: 'Yes, permanently delete this pipeline',
      danger: true,
      params: { kind: 'delete-pipeline', pipelineId: id },
      after: () => {
        store.back();
        void store.loadList(true);
      },
    });
  return (
    <>
      {isActive(pipeline.status) ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="cancel-pipeline" disabled={store.busy} onClick={() => edit('cancel-pipeline')}>
          Cancel pipeline
        </button>
      ) : null}
      {failed && !isActive(pipeline.status) ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="retry-pipeline" disabled={store.busy} onClick={() => edit('retry-pipeline')}>
          {PICONS.refresh(11)}
          <span>Retry failed jobs</span>
        </button>
      ) : null}
      <button type="button" className="ws-btn ws-btn--sm ws-btn--danger" data-act="delete-pipeline" disabled={store.busy} onClick={confirmDelete}>
        Delete
      </button>
      <OpenOnGitlab url={pipeline.webUrl} />
    </>
  );
}

function Details({ detail, now }: Readonly<{ detail: PipelineDetail; now: Date }>): ReactElement {
  const { pipeline } = detail;
  return (
    <div className="act-summary-box" data-section="details">
      <div>
        <div className="act-k">Ref</div>
        <div className="act-v">
          {pipeline.tag ? 'tag ' : ''}
          {refOf(pipeline)}
        </div>
      </div>
      <div>
        <div className="act-k">Commit</div>
        <div className="act-v act-mono">{shortSha(pipeline.sha)}</div>
      </div>
      <div>
        <div className="act-k">Duration</div>
        <div className="act-v">{took(pipeline, now) || 'not started'}</div>
      </div>
      <div>
        <div className="act-k">{pipeline.coverage ? 'Coverage' : 'Queued'}</div>
        <div className="act-v">{pipeline.coverage ? `${pipeline.coverage}%` : seconds(pipeline.queuedDuration) || 'no wait'}</div>
      </div>
    </div>
  );
}

function Banners({ detail, error }: Readonly<{ detail: PipelineDetail; error: string | null }>): ReactElement {
  return (
    <>
      {error ? (
        <div className="act-banner act-banner--warn">
          <span>{error}</span>
        </div>
      ) : null}
      {detail.pipeline.yamlErrors ? (
        <div className="act-banner act-banner--warn" data-section="yaml-errors">
          <span>{detail.pipeline.yamlErrors}</span>
        </div>
      ) : null}
    </>
  );
}

function Graph({ detail, store }: Readonly<{ detail: PipelineDetail; store: PipelinesStore }>): ReactElement {
  const now = new Date();
  return (
    <div className="act-graph-wrap" data-section="graph">
      <div className="act-graph-scroll">
        <div className="act-graph">{detail.stages.length ? detail.stages.map((stage) => <StageColumn key={stage.name} stage={stage} store={store} projectId={detail.pipeline.projectId} now={now} />) : <div className="act-empty-list">This pipeline has no jobs.</div>}</div>
      </div>
    </div>
  );
}

function Loaded({ store, detail, error }: Readonly<{ store: PipelinesStore; detail: PipelineDetail; error: string | null }>): ReactElement {
  const { pipeline } = detail;
  const now = new Date();
  const sub = (
    <Dotted
      parts={[
        stateOf(pipeline.status).label,
        sourceWords(pipeline.source),
        pipeline.user && (
          <>
            started by <Who person={pipeline.user} />
          </>
        ),
        relative(pipeline.finishedAt ?? pipeline.startedAt ?? pipeline.createdAt, now),
      ]}
    />
  );
  return (
    <>
      <PageHead title={titleOf(pipeline)} sub={sub} icon={<Status status={pipeline.status} size={18} />} onBack={() => store.back()}>
        <Actions detail={detail} store={store} />
      </PageHead>
      <Banners detail={detail} error={error} />
      <Details detail={detail} now={now} />
      <Graph detail={detail} store={store} />
      {detail.summary ? <Summary summary={detail.summary} /> : null}
      {detail.variables?.length ? <Variables variables={detail.variables} /> : null}
    </>
  );
}

export function PipelinePage({ store, id }: Readonly<{ store: PipelinesStore; id: number }>): ReactElement {
  const entry = store.slot(store.pipelines, id);
  if (entry.data) return <Loaded store={store} detail={entry.data} error={entry.error} />;
  const head = <PageHead title={`Pipeline ${id}`} onBack={() => store.back()} />;
  if (entry.error)
    return (
      <>
        {head}
        <ErrorBlock error={entry.error} code={entry.code} what="The pipeline" onRetry={() => void store.loadPipeline(id)} />
      </>
    );
  return (
    <>
      {head}
      <Loading text="Reading the pipeline…" />
    </>
  );
}
