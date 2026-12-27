// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar over the tab: the period, the totals in one line, the history to download, the review and the memory updates, and a quiet line while the past is still being read.
import type { ReactElement } from 'react';
import type { ActivityOverview } from '../../../../shared/src/activity-types';
import type { PProject } from '../projects/types';
import { totalsText } from './format';
import { showHistoryDialog } from './HistoryDialog';
import { MemoryButtons } from './MemoryButtons';
import { PERIODS } from './period';
import type { Period } from './period';
import { ReviewButton } from './ReviewButton';

export interface ActivityBarProps {
  project: PProject;
  overview: ActivityOverview;
  period: Period;
  onPeriod: (period: Period) => void;
  /** The totals are those of another period: the new ones are on their way. */
  refreshing: boolean;
}

export function ActivityBar({ project, overview, period, onPeriod, refreshing }: Readonly<ActivityBarProps>): ReactElement {
  const { progress, settings } = overview;
  return (
    <div className="ac-bar">
      <div className="ac-bar-line">
        <div className="ac-seg" role="group" aria-label="Period">
          {PERIODS.map((one) => (
            <button key={one.period} type="button" className="ac-seg-btn" aria-pressed={period === one.period} onClick={() => onPeriod(one.period)}>
              {one.label}
            </button>
          ))}
        </div>
        <span className={`ac-totals${refreshing ? ' is-stale' : ''}`}>{totalsText(overview)}</span>
        <span className="ws-flex"></span>
        <button
          type="button"
          className="ws-ghost ac-download"
          title="A file with the brief, the sessions and what they did"
          onClick={() => {
            showHistoryDialog(project.id);
          }}
        >
          Download the history…
        </button>
        {settings.review ? <ReviewButton project={project} /> : null}
        {settings.memory ? <MemoryButtons key={project.id} projectId={project.id} /> : null}
      </div>
      {progress === null ? null : (
        <div className="ac-progress" role="status">
          Reading past sessions: {progress.done.toLocaleString('en-US')} of {progress.total.toLocaleString('en-US')} transcripts
        </div>
      )}
    </div>
  );
}
