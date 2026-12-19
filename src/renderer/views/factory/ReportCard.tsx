// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "While you were away": what the factory did since the user last looked at the tab, with the decisions it took alone.
import type { ReactElement } from 'react';
import type { FactoryJobView, FactoryLevel, FactoryReport } from '../../../common/factory/types';
import { factoryApi } from './api';
import { autonomyLabel } from './labels';
import { needsYou, readyGroupLabel } from './model';
import { useFactoryRequest } from './use-request';

export interface ReportCardProps {
  readonly projectId: string;
  readonly report: FactoryReport;
  /** The project's level: the step down to L2 is for a project that merges alone. */
  readonly level: FactoryLevel;
  /** The jobs now: a job with no pull request (a folder without GitHub) is not listed as one. */
  readonly jobs: readonly FactoryJobView[];
  /** The user said they got it: the card goes away. */
  readonly onDone: () => void;
}

interface Row {
  jobId: string;
  title: string;
  note?: string;
}

function Group({ label, rows }: Readonly<{ label: string; rows: readonly Row[] }>): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <div className="fx-report-group">
      <h4 className="fx-report-head">{label} <span className="fx-section-count">{rows.length}</span></h4>
      <ul className="fx-report-list">
        {rows.map(row => (
          <li key={`${label}:${row.jobId}`} className="fx-report-row">
            <span className="fx-report-title">{row.title}</span>
            {row.note === undefined ? null : <span className="fx-report-note">{row.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The jobs of the report that still wait for the user. The report is the one the tab had when it opened, kept as it was: a job
 * that has moved on since (answered, approved, rejected, stopped) no longer needs anyone. A job the page does not know is kept.
 */
function stillWaiting(rows: FactoryReport['needsYou'], jobs: readonly FactoryJobView[]): FactoryReport['needsYou'] {
  const waiting = new Set(needsYou(jobs).map(job => job.id));
  const known = new Set(jobs.map(job => job.id));
  return rows.filter(row => waiting.has(row.jobId) || !known.has(row.jobId));
}

export function ReportCard({ projectId, report, level, jobs, onDone }: Readonly<ReportCardProps>): ReactElement {
  const { error, busy, run } = useFactoryRequest();
  const seen = (): void => { void run(() => factoryApi().factoryAction(projectId, { op: 'seen' })).then((ok) => { if (ok) onDone(); }); };
  // Through the action of the dialog, not a save of the settings: the open jobs that were to merge go to a pull request, and the consent goes.
  const supervise = (): void => { void run(() => factoryApi().factoryAction(projectId, { op: 'autonomy', to: 'pr' })); };
  return (
    <section className="fx-report" aria-label="While you were away">
      <h3 className="fx-section-head">While you were away</h3>
      <Group label="Merged" rows={report.merged} />
      <Group label={readyGroupLabel(report.prReady.flatMap(row => jobs.filter(job => job.id === row.jobId)))} rows={report.prReady} />
      <Group label="Needs you" rows={stillWaiting(report.needsYou, jobs)} />
      <Group label="Stopped" rows={report.stopped.map(({ jobId, title, why }) => ({ jobId, title, note: why }))} />
      <Group label="Decided alone" rows={report.decided.map(({ jobId, title, decision }) => ({ jobId, title, note: decision }))} />
      <div className="fx-report-actions">
        <button type="button" className="fx-btn fx-btn-primary" disabled={busy} onClick={seen}>Got it</button>
        {level === 'merge' ? <button type="button" className="fx-btn" disabled={busy} onClick={supervise}>{`Switch to ${autonomyLabel('pr')}`}</button> : null}
      </div>
      {error === null ? null : <div className="fx-error" role="alert">{error}</div>}
    </section>
  );
}
