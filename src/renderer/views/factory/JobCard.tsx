// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job on the board: what it is, where it is, how its checks and reviews stand.
import type { KeyboardEvent, ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { cardChips, cardNotes, clipReason, formatAge, jobCostText, rejectedReason, sourceLine, stageLabelOf } from '../../../../shared/src/factory-board-model';

export interface JobCardProps {
  readonly job: FactoryJobView;
  readonly onOpen: (job: FactoryJobView) => void;
  /** Why the job still waits in the queue, when something other than a chip of the run bar says so. */
  readonly waiting?: string | null;
}

function CardMeta({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  const { item } = job;
  const { risk, round } = cardNotes(job);
  return (
    <div className="fx-card-meta">
      <span className="fx-card-source">{sourceLine(item.source, item.id)}</span>
      <span className="fx-card-stage">{stageLabelOf(job)}</span>
      {risk !== null && <span className={`fx-card-risk fx-risk-${job.risk}`}>{risk}</span>}
      {round !== null && <span className="fx-card-round">{round}</span>}
    </div>
  );
}

function CardReason({ job }: Readonly<{ job: FactoryJobView }>): ReactElement | null {
  const reason = rejectedReason(job);
  return reason === null ? null : (
    <div className="fx-card-meta fx-card-reason" title={reason}>
      {clipReason(reason)}
    </div>
  );
}

function CardChips({ job }: Readonly<{ job: FactoryJobView }>): ReactElement | null {
  const chips = cardChips(job);
  if (chips.length === 0) return null;
  return (
    <div className="fx-card-chips">
      {chips.map((chip) => (
        <span key={chip.key} className={`fx-chip fx-chip-${chip.kind} fx-chip-${chip.tone}`}>
          {chip.text}
        </span>
      ))}
    </div>
  );
}

function CardFoot({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  return (
    <div className="fx-card-foot">
      <span className="fx-card-cost">{jobCostText(job)}</span>
      <span className="fx-card-age">{formatAge(job.updatedAt, Date.now())}</span>
      {job.pr && (
        <a className="fx-card-pr" href={job.pr.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
          PR #{job.pr.number}
        </a>
      )}
      {job.active && <span className="fx-card-active-mark">Active</span>}
    </div>
  );
}

export function JobCard({ job, onOpen, waiting = null }: Readonly<JobCardProps>): ReactElement {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // The keys of the PR link inside the card are the link's.
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    onOpen(job);
  };
  return (
    <div className={`fx-card${job.active ? ' fx-card-active' : ''}`} role="button" tabIndex={0} data-job={job.id} onClick={() => onOpen(job)} onKeyDown={onKeyDown}>
      <div className="fx-card-title">{job.item.title}</div>
      <CardMeta job={job} />
      <CardReason job={job} />
      {waiting === null ? null : <div className="fx-card-meta fx-card-wait">{waiting}</div>}
      <CardChips job={job} />
      <CardFoot job={job} />
    </div>
  );
}
