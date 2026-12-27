// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The four Manage lists of the Pipelines view, as tables of rows: the pipeline schedules (run now, edit, take over,
// delete), the runners that can take the project's jobs, the environments (stop) and their deployments.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { relative } from '../../actions/run/format';
import { Dotted, PICONS, Status, Who, openOutside } from './parts';
import { shortSha } from './format';
import type { PipelinesStore } from './store';
import type { Deployment, Environment, Runner, Schedule } from './types';

/** A table: its heads and its rows, laid out in columns of `columns`. */
export function Table({ heads, columns, children }: Readonly<{ heads: string[]; columns: string; children: ReactNode }>): ReactElement {
  const style: CSSProperties = { gridTemplateColumns: columns };
  return (
    <div className="act-table">
      <div className="act-tr act-th" style={style}>
        {heads.map((head) => (
          <span key={head}>{head}</span>
        ))}
      </div>
      {children}
    </div>
  );
}

export const Row = ({ columns, children }: Readonly<{ columns: string; children: ReactNode }>): ReactElement => (
  <div className="act-tr" style={{ gridTemplateColumns: columns }}>
    {children}
  </div>
);

const SCHEDULE_COLUMNS = 'minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1.2fr) minmax(0, 1fr) auto';

function ScheduleActions({ schedule, store }: Readonly<{ schedule: Schedule; store: PipelinesStore }>): ReactElement {
  const params = (kind: string): Record<string, unknown> => ({ kind, scheduleId: schedule.id });
  return (
    <span className="act-page-actions">
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="schedule-run" title="Run now" aria-label={`Run ${schedule.description} now`} disabled={store.busy || !schedule.active} onClick={() => void store.edit(params('schedule-run'))}>
        {PICONS.refresh(11)}
      </button>
      <button type="button" className="ws-btn ws-btn--sm" data-act="schedule-edit" onClick={() => store.openDialog({ kind: 'schedule', schedule })}>
        Edit
      </button>
      <button type="button" className="ws-btn ws-btn--sm" data-act="schedule-take" title="Make yourself the owner of the schedule" disabled={store.busy} onClick={() => void store.edit(params('schedule-take-ownership'))}>
        Take ownership
      </button>
      <button
        type="button"
        className="ws-btn ws-btn--sm ws-btn--danger"
        data-act="schedule-delete"
        disabled={store.busy}
        onClick={() => store.openDialog({ kind: 'confirm', title: 'Delete schedule?', body: `Delete the schedule "${schedule.description}"? Its pipelines stay.`, primaryLabel: 'Yes, delete this schedule', danger: true, params: params('schedule-delete') })}
      >
        Delete
      </button>
    </span>
  );
}

export function Schedules({ items, store, now }: Readonly<{ items: Schedule[]; store: PipelinesStore; now: Date }>): ReactElement {
  if (!items.length) return <div className="act-empty-list">There are no pipeline schedules.</div>;
  return (
    <Table heads={['Description', 'Runs', 'Next run', 'Last pipeline', '']} columns={SCHEDULE_COLUMNS}>
      {items.map((schedule) => {
        const last = schedule.lastPipeline;
        return (
          <Row key={schedule.id} columns={SCHEDULE_COLUMNS}>
            <span>
              <strong>{schedule.description}</strong> <span className="act-branch">{schedule.ref.replace(/^refs\/(?:heads|tags)\//, '')}</span>
              {schedule.active ? null : <span className="act-nav-tag"> inactive</span>}
              <br />
              <span className="act-subtle">Owner: {schedule.owner ? <Who person={schedule.owner} /> : 'nobody'}</span>
            </span>
            <span className="act-mono" title={schedule.timezone}>
              {schedule.cron}
            </span>
            <span>{schedule.active && schedule.nextRunAt ? relative(schedule.nextRunAt, now) || schedule.nextRunAt : 'not planned'}</span>
            <span>
              {last ? (
                <button type="button" className="act-link" data-act="open-pipeline" onClick={() => store.go({ kind: 'pipeline', id: last.id })}>
                  <Status status={last.status} size={12} /> #{last.id}
                </button>
              ) : (
                'none yet'
              )}
            </span>
            <ScheduleActions schedule={schedule} store={store} />
          </Row>
        );
      })}
    </Table>
  );
}

const RUNNER_COLUMNS = 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) 60px';

export function Runners({ items }: Readonly<{ items: Runner[] }>): ReactElement {
  if (!items.length) return <div className="act-empty-list">No runner can take this project's jobs.</div>;
  const words = (runner: Runner): string => {
    if (runner.paused) return 'paused';
    return runner.online ? 'online' : runner.status.replace(/_/g, ' ') || 'offline';
  };
  return (
    <Table heads={['Runner', 'Type', 'Status', 'Id']} columns={RUNNER_COLUMNS}>
      {items.map((runner) => (
        <Row key={runner.id} columns={RUNNER_COLUMNS}>
          <span>
            {runner.description || `Runner ${runner.id}`}
            {runner.shared ? <span className="act-label"> shared</span> : null}
          </span>
          <span className="act-subtle">{runner.type.replace(/_type$/, '').replace(/_/g, ' ')}</span>
          <span className={`act-runner-status act-runner-status--${runner.online && !runner.paused ? 'idle' : 'offline'}`}>{words(runner)}</span>
          <span className="act-subtle">#{runner.id}</span>
        </Row>
      ))}
    </Table>
  );
}

function lastWords(environment: Environment): string {
  if (environment.state === 'stopped') return 'Stopped';
  return environment.lastDeployment ? `Last deployment: ${environment.lastDeployment.ref}` : 'No deployment yet';
}

export function Environments({ items, store }: Readonly<{ items: Environment[]; store: PipelinesStore }>): ReactElement {
  if (!items.length) return <div className="act-empty-list">There are no environments here.</div>;
  const stop = (environment: Environment): void =>
    store.openDialog({
      kind: 'confirm',
      title: 'Stop environment?',
      body: `Stop the environment "${environment.name}"? Its stop job runs, if it has one.`,
      primaryLabel: 'Yes, stop this environment',
      danger: true,
      params: { kind: 'environment-stop', environmentId: environment.id },
    });
  return (
    <div className="act-env-cards">
      {items.map((environment) => (
        <div key={environment.id} className="act-env-card" data-environment={environment.name}>
          <div className="act-env-name">
            {environment.lastDeployment ? <Status status={environment.lastDeployment.status} size={13} /> : null}
            {environment.name}
            {environment.tier ? <span className="act-nav-tag">{environment.tier}</span> : null}
          </div>
          {environment.externalUrl ? (
            <button type="button" className="act-link" data-act="open-environment" onClick={() => openOutside(environment.externalUrl)}>
              {environment.externalUrl}
            </button>
          ) : null}
          <span className="act-subtle">{lastWords(environment)}</span>
          {environment.state === 'available' ? (
            <button type="button" className="ws-btn ws-btn--sm ws-btn--danger" data-act="environment-stop" disabled={store.busy} onClick={() => stop(environment)}>
              Stop
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

const DEPLOYMENT_COLUMNS = 'minmax(0, 1.2fr) minmax(0, 1.4fr) minmax(0, 1.2fr) minmax(0, 1fr) auto';

export function Deployments({ items, store, now }: Readonly<{ items: Deployment[]; store: PipelinesStore; now: Date }>): ReactElement {
  if (!items.length) return <div className="act-empty-list">There are no deployments here.</div>;
  return (
    <Table heads={['Environment', 'Ref', 'Job', 'When', '']} columns={DEPLOYMENT_COLUMNS}>
      {items.map((deployment) => {
        const { jobId, pipelineId } = deployment;
        return (
          <Row key={deployment.id} columns={DEPLOYMENT_COLUMNS}>
            <span>
              <Status status={deployment.status} size={12} /> {deployment.environment}
            </span>
            <span>
              <span className="act-branch">{deployment.ref}</span> <span className="act-mono act-subtle">{shortSha(deployment.sha)}</span>
            </span>
            <span>
              {jobId === null ? (
                <span className="act-subtle">none</span>
              ) : (
                <button type="button" className="act-link" data-act="open-job" onClick={() => store.go({ kind: 'job', id: jobId })}>
                  {deployment.jobName ?? `#${jobId}`}
                </button>
              )}
            </span>
            <span className="act-subtle">
              <Dotted parts={[relative(deployment.updatedAt ?? deployment.createdAt, now), deployment.user && <Who person={deployment.user} />]} />
            </span>
            <span>
              {pipelineId === null ? null : (
                <button type="button" className="act-link" data-act="open-pipeline" onClick={() => store.go({ kind: 'pipeline', id: pipelineId })}>
                  Pipeline #{pipelineId}
                </button>
              )}
            </span>
          </Row>
        );
      })}
    </Table>
  );
}
