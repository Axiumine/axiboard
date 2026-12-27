// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "While you were away": what the factory did since the user last looked at the tab, with the decisions it took alone.
import type { ReactElement } from 'react';
import type { FactoryJobView, FactoryLevel, FactoryReport } from '../../../common/factory/types';
import { factoryApi } from './api';
import { REPORT_SEEN, REPORT_TITLE, reportGroups, superviseLabel } from '../../../../shared/src/factory-board-model';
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

function Group({ label, rows, uncounted }: Readonly<{ label: string; rows: readonly Row[]; uncounted: boolean }>): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <div className="fx-report-group">
      <h4 className="fx-report-head">
        {label} {uncounted ? null : <span className="fx-section-count">{rows.length}</span>}
      </h4>
      <ul className="fx-report-list">
        {rows.map((row) => (
          <li key={`${label}:${row.jobId}`} className="fx-report-row">
            <span className="fx-report-title">{row.title}</span>
            {row.note === undefined ? null : <span className="fx-report-note">{row.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReportCard({ projectId, report, level, jobs, onDone }: Readonly<ReportCardProps>): ReactElement {
  const { error, busy, run } = useFactoryRequest();
  const seen = (): void => {
    void run(() => factoryApi().factoryAction(projectId, { op: 'seen' })).then((ok) => {
      if (ok) onDone();
    });
  };
  // Through the action of the dialog, not a save of the settings: the open jobs that were to merge go to a pull request, and the consent goes.
  const supervise = (): void => {
    void run(() => factoryApi().factoryAction(projectId, { op: 'autonomy', to: 'pr' }));
  };
  return (
    <section className="fx-report" aria-label={REPORT_TITLE}>
      <h3 className="fx-section-head">{REPORT_TITLE}</h3>
      {reportGroups(report, jobs).map((group) => (
        <Group key={group.label} label={group.label} rows={group.rows} uncounted={group.uncounted === true} />
      ))}
      <div className="fx-report-actions">
        <button type="button" className="fx-btn fx-btn-primary" disabled={busy} onClick={seen}>
          {REPORT_SEEN}
        </button>
        {superviseLabel(level) === null ? null : (
          <button type="button" className="fx-btn" disabled={busy} onClick={supervise}>
            {superviseLabel(level)}
          </button>
        )}
      </div>
      {error === null ? null : (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
