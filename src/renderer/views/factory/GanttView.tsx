// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Gantt view: a row for each job, with a bar for every stage it went through (as long as it really took, the running one
// growing to now) and the stages it still has to go through after them, in equal slots: only as many as the row with the
// most left needs, so that when no job has any, the real part takes the whole width.
import type { CSSProperties, ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { ganttModel } from '../../../../shared/src/factory-gantt-model';
import type { GanttBar } from '../../../../shared/src/factory-gantt-model';
import { NO_JOBS, stageLabelOf } from '../../../../shared/src/factory-board-model';
import { useNow } from './use-now';

export interface GanttViewProps {
  readonly jobs: readonly FactoryJobView[];
  /** The time the view is drawn at, in milliseconds. */
  readonly now: number;
  readonly onOpen: (job: FactoryJobView) => void;
}

/** How often the running bars grow. */
const REFRESH_MS = 30 * 1000;

const vars = (values: Record<string, number>): CSSProperties => values;
const fraction = (value: number): number => Number(value.toFixed(5));

function Bar({ bar }: Readonly<{ bar: GanttBar }>): ReactElement {
  const place = bar.kind === 'planned' ? vars({ '--fx-slot-at': bar.slot }) : vars({ '--fx-from': fraction(bar.from), '--fx-span': fraction(bar.span) });
  return (
    <span className={`fx-gantt-bar fx-gantt-bar-${bar.kind} fx-gantt-st-${bar.stage}`} style={place} title={bar.title} aria-label={bar.title}>
      {bar.labelled ? bar.label : null}
    </span>
  );
}

export function GanttView({ jobs, now, onOpen }: Readonly<GanttViewProps>): ReactElement {
  if (jobs.length === 0) return <div className="fx-gantt fx-gantt-empty">{NO_JOBS}</div>;
  const { rows, ticks, slots } = ganttModel(jobs, now);
  return (
    <div className="fx-gantt" style={vars({ '--fx-slots': slots })} role="group" aria-label="Stage times">
      <div className="fx-gantt-axis">
        <span className="fx-gantt-head">Job</span>
        <span className="fx-gantt-track">
          {ticks.map((tick) => (
            <span key={tick.at} className="fx-gantt-tick" style={vars({ '--fx-from': tick.at })}>
              {tick.label}
            </span>
          ))}
        </span>
      </div>
      {rows.map(({ job, running, bars }) => (
        <button key={job.id} type="button" className={`fx-gantt-row${running ? '' : ' fx-gantt-row-over'}`} onClick={() => onOpen(job)}>
          <span className="fx-gantt-name">
            <span className="fx-gantt-title" title={job.item.title}>
              {job.item.title}
            </span>
            <span className="fx-gantt-stage">{stageLabelOf(job)}</span>
          </span>
          <span className="fx-gantt-track">
            {bars.map((bar) => (
              <Bar key={bar.key} bar={bar} />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The Gantt view, drawn again every half minute so the running bars grow. */
export function LiveGantt({ jobs, onOpen }: Readonly<Omit<GanttViewProps, 'now'>>): ReactElement {
  return <GanttView jobs={jobs} now={useNow(REFRESH_MS)} onOpen={onOpen} />;
}
