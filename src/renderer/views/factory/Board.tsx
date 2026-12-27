// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board: a column for each part of the pipeline, with the jobs in it.
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { JobCard } from './JobCard';
import { NO_JOBS, columnsOf } from '../../../../shared/src/factory-board-model';

export interface BoardProps {
  readonly jobs: readonly FactoryJobView[];
  readonly onOpen: (job: FactoryJobView) => void;
  /** Why a queued job waits (the daily limit, every slot taken), or null. */
  readonly waiting?: (job: FactoryJobView) => string | null;
}

export function Board({ jobs, onOpen, waiting }: Readonly<BoardProps>): ReactElement {
  if (jobs.length === 0) return <div className="fx-board fx-board-empty">{NO_JOBS}</div>;
  return (
    <div className="fx-board">
      {columnsOf(jobs).map((column) => (
        <section key={column.key} className={`fx-column fx-column-${column.key}`} aria-label={column.label}>
          <h4 className="fx-column-head">
            <span className="fx-column-name">{column.label}</span>
            <span className="fx-column-count">{column.jobs.length}</span>
          </h4>
          {column.jobs.map((job) => (
            <JobCard key={job.id} job={job} onOpen={onOpen} waiting={waiting?.(job) ?? null} />
          ))}
        </section>
      ))}
    </div>
  );
}
