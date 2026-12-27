// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pipelines tab of a merge request's page: the pipelines it ran, the latest first, each with its jobs by stage once opened.
import type { ReactElement } from 'react';
import { Icon } from '../../issues/parts';
import { When } from '../../pull-requests/commits-checks';
import type { MrCtx } from './mr-actions';
import { loadJobs, loadPart, togglePipeline } from './mr-controller';
import type { JobView, PipelineView } from './model';
import { PartShell } from './PartShell';
import { pipelineWords } from './parts';
import type { Kind } from './parts';

const DOT: Record<Kind, string> = { ok: 'ok', fail: 'fail', wait: 'wait', none: 'muted' };
const ICON: Record<Kind, string> = { ok: 'pass', fail: 'fail', wait: 'pending', none: 'skipped' };

/** The jobs grouped by stage, in the order GitLab lists them. */
export function byStage(jobs: JobView[]): [stage: string, jobs: JobView[]][] {
  const stages = new Map<string, JobView[]>();
  for (const job of jobs) stages.set(job.stage, [...(stages.get(job.stage) ?? []), job]);
  return [...stages];
}

const durationText = (seconds: number | null): string => (seconds === null ? '' : `${Math.round(seconds)} s`);

function Job({ job }: Readonly<{ job: JobView }>): ReactElement {
  const { kind, words } = pipelineWords(job.status);
  return (
    <div className="pr-check" data-job={job.id}>
      <span className={`pr-check-icon pr-check-icon--${ICON[kind]}`} title={words} />
      <span className="pr-check-name">{job.name}</span>
      <span className="pr-check-title">{`${words}${job.allowFailure && kind === 'fail' ? ' (allowed to fail)' : ''}`}</span>
      <span className="pr-check-time">{durationText(job.duration)}</span>
      {job.url ? (
        <button
          type="button"
          className="pr-link-btn"
          onClick={() => {
            void window.api.openExternal(job.url);
          }}
        >
          View
        </button>
      ) : null}
    </div>
  );
}

function Jobs({ ctx, pipeline }: Readonly<{ ctx: MrCtx; pipeline: PipelineView }>): ReactElement {
  const part = ctx.detail.jobs.get(pipeline.id);
  if (!part)
    return (
      <div className="pr-muted">
        <span className="git-loading-dot"></span>Reading the jobs…
      </div>
    );
  return (
    <PartShell
      part={part}
      what="jobs"
      retry={() => {
        void loadJobs(ctx.ctl, ctx.iid, pipeline.id);
      }}
    >
      {(jobs) => (
        <>
          {jobs.length ? (
            byStage(jobs).map(([stage, list]) => (
              <div key={stage} className="pr-check-group">
                <div className="pr-check-group-head">
                  <span>{stage}</span>
                </div>
                {list.map((job) => (
                  <Job key={job.id} job={job} />
                ))}
              </div>
            ))
          ) : (
            <div className="pr-muted">No jobs.</div>
          )}
        </>
      )}
    </PartShell>
  );
}

function Pipeline({ ctx, pipeline }: Readonly<{ ctx: MrCtx; pipeline: PipelineView }>): ReactElement {
  const { kind, words } = pipelineWords(pipeline.status);
  const open = ctx.detail.openPipelines.has(pipeline.id);
  return (
    <div className="pr-check-group" data-pipeline={pipeline.id}>
      <div className="pr-check-group-head">
        <span className={`pr-dot pr-dot--${DOT[kind]}`} />
        <button type="button" className="pr-link-btn" aria-expanded={open} onClick={() => togglePipeline(ctx.ctl, ctx.iid, pipeline.id)}>{`Pipeline #${pipeline.iid || pipeline.id}`}</button>
        <span>{[words, pipeline.source.replace(/_/g, ' ')].filter(Boolean).join(' · ')}</span>
        <When iso={pipeline.updatedAt ?? pipeline.createdAt} />
        {pipeline.url ? (
          <button
            type="button"
            className="ws-btn ws-btn--sm ws-btn--icon"
            title="Open the pipeline on GitLab"
            aria-label="Open the pipeline on GitLab"
            onClick={() => {
              void window.api.openExternal(pipeline.url);
            }}
          >
            <Icon name="globe" size={12} />
          </button>
        ) : null}
      </div>
      {open ? <Jobs ctx={ctx} pipeline={pipeline} /> : null}
    </div>
  );
}

export function Pipelines({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { ctl, iid, detail } = ctx;
  return (
    <PartShell
      part={detail.pipelines}
      what="pipelines"
      retry={() => {
        void loadPart(ctl, iid, 'pipelines');
      }}
    >
      {(pipelines) => <div className="pr-checks">{pipelines.length ? pipelines.map((pipeline) => <Pipeline key={pipeline.id} ctx={ctx} pipeline={pipeline} />) : <div className="pr-muted">This merge request has no pipelines.</div>}</div>}
    </PartShell>
  );
}
