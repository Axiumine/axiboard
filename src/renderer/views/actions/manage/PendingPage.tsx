// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pending jobs page: every job of the repository that has not started, and
// why it waits (the table of Axirunners' dashboard, read through gh), with a
// picker for the columns shown. ManageView draws it for the page 'pending'.
import * as React from 'react';
import { Popover } from '../../../ui/Popover';
import { ManageController } from './controller';
import { GlobeIcon } from './icons';
import { COLUMNS, gridTemplate, reasonInfo, waitedFor } from './pending-model';
import type { ColumnKey } from './pending-model';
import { ErrorState, Loading } from './pieces';
import type { ManageHost, ManageSnapshot, PendingAnswer, PendingJob } from './types';

const plural = (n: number, word: string): string => (n === 1 ? `${n} ${word}` : `${n} ${word}s`);

function Reason({ reason }: Readonly<{ reason: string }>): React.ReactElement {
  const info = reasonInfo(reason);
  return (
    <span className={['act-reason', `act-state--${info.bucket}`].join(' ')} title={info.hint}>
      ● {info.text}
    </span>
  );
}

function Link({ job, host }: Readonly<{ job: PendingJob; host: ManageHost }>): React.ReactElement {
  const open = (): void => host.openRun(job.jobId ? { kind: 'job', runId: job.runId, jobId: job.jobId, attempt: null } : { kind: 'run', runId: job.runId, attempt: null, tab: 'summary' });
  return (
    <span className="act-pending-links">
      <button type="button" className="act-link" data-act="pending-open" onClick={open}>
        Open
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="pending-browser" title="Open on GitHub in the browser" aria-label="Open on GitHub in the browser" onClick={() => host.openLink('link-browser', { url: job.url })}>
        <GlobeIcon size={11} />
      </button>
    </span>
  );
}

interface CellProps {
  column: ColumnKey;
  job: PendingJob;
  data: PendingAnswer;
  now: number;
  host: ManageHost;
}

function Cell({ column, job, data, now, host }: Readonly<CellProps>): React.ReactElement {
  switch (column) {
    case 'waiting':
      return (
        <span role="cell" title={job.since}>
          {waitedFor(job.since, now)}
        </span>
      );
    case 'reason':
      return (
        <span role="cell">
          <Reason reason={job.reason} />
        </span>
      );
    case 'job':
      return (
        <span role="cell" title={job.job}>
          {job.job || <span className="act-subtle">(whole run)</span>}
        </span>
      );
    case 'labels':
      return (
        <span role="cell">
          {job.labels.map((l) => (
            <React.Fragment key={l}>
              <span className="act-label">{l}</span>{' '}
            </React.Fragment>
          ))}
        </span>
      );
    case 'repository':
      return <span role="cell">{data.repo}</span>;
    case 'owner':
      return <span role="cell">{data.owner}</span>;
    case 'link':
      return (
        <span role="cell">
          <Link job={job} host={host} />
        </span>
      );
    default:
      return (
        <span role="cell" title={job[column]}>
          {job[column]}
        </span>
      );
  }
}

function ColumnsPopover({ anchor, columns, controller, onClose }: Readonly<{ anchor: Element; columns: ColumnKey[]; controller: ManageController; onClose: () => void }>): React.ReactElement {
  return (
    <Popover anchor={anchor} className="task-popover act-cols-popover" onClose={onClose} closeOnEscape>
      <div className="task-popover-header">
        <span>Columns</span>
        <button type="button" className="act-link" data-act="columns-reset" onClick={() => controller.resetColumns()}>
          Reset
        </button>
      </div>
      {COLUMNS.map((c) => (
        <label key={c.key} className="act-cols-item">
          <input type="checkbox" checked={columns.includes(c.key)} disabled={columns.length === 1 && columns.includes(c.key)} onChange={() => controller.toggleColumn(c.key)} />
          <span>{c.label}</span>
        </label>
      ))}
    </Popover>
  );
}

function Notes({ data }: Readonly<{ data: PendingAnswer }>): React.ReactElement | null {
  const notes = [
    data.truncated ? `Only the newest ${plural(data.runs, 'unfinished run')} are looked at.` : '',
    data.runnersComplete ? '' : 'Some runners could not be read (GitHub shows them to the admins of the repository and of its organization), so a job no known runner takes shows as "Runners not readable".',
  ].filter(Boolean);
  return notes.length ? (
    <div className="act-banner act-banner--warn">
      {notes.map((n) => (
        <span key={n}>{n}</span>
      ))}
    </div>
  ) : null;
}

function Table({ data, columns, host }: Readonly<{ data: PendingAnswer; columns: ColumnKey[]; host: ManageHost }>): React.ReactElement {
  const shown = COLUMNS.filter((c) => columns.includes(c.key));
  const now = Date.now();
  return (
    <div className="act-pending-scroll">
      <div className="act-table act-pending" role="table" style={{ '--act-pending-grid': gridTemplate(columns) }}>
        <div className="act-tr act-th" role="row">
          {shown.map((c) => (
            <span role="columnheader" key={c.key}>
              {c.label}
            </span>
          ))}
        </div>
        {data.jobs.map((job) => (
          <div className="act-tr" role="row" key={job.key}>
            {shown.map((c) => (
              <Cell key={c.key} column={c.key} job={job} data={data} now={now} host={host} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** What the head says under the title: how many jobs wait and how many of them will not start by themselves. */
function subtitleOf(data: PendingAnswer | null): string {
  if (!data) return 'Jobs waiting to start, and why';
  const stuck = data.jobs.filter((j) => reasonInfo(j.reason).stuck).length;
  const waiting = `${plural(data.jobs.length, 'job')} waiting`;
  return stuck ? `${waiting}, ${stuck} will not start by themselves` : waiting;
}

export function PendingPage({ controller, snap }: Readonly<{ controller: ManageController; snap: ManageSnapshot }>): React.ReactElement {
  const { host } = controller;
  const { entry, columns } = snap.pending;
  const [anchor, setAnchor] = React.useState<Element | null>(null);
  const data = entry.data;
  const subtitle = subtitleOf(data);
  const head = (
    <div className="act-page-head">
      <div className="act-page-title">
        <h2>Pending jobs</h2>
        <span className="act-subtle">{subtitle}</span>
      </div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm" data-act="columns" aria-haspopup="true" aria-expanded={!!anchor} title="Choose the columns shown" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
          Columns
        </button>
      </div>
      {anchor ? <ColumnsPopover anchor={anchor} columns={columns} controller={controller} onClose={() => setAnchor(null)} /> : null}
    </div>
  );
  if (!data && entry.loading)
    return (
      <>
        {head}
        <Loading text="Reading the waiting jobs…" />
      </>
    );
  if (!data)
    return (
      <>
        {head}
        {entry.error ? <ErrorState entry={entry} what="The waiting jobs" host={host} /> : null}
      </>
    );
  return (
    <>
      {head}
      <Notes data={data} />
      {data.jobs.length ? <Table data={data} columns={columns} host={host} /> : <div className="act-empty-list">No job is waiting.</div>}
    </>
  );
}
