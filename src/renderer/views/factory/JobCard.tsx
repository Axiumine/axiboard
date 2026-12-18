// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job on the board: what it is, where it is, how its checks and reviews stand.
import type { KeyboardEvent, ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { SOURCE_LABELS, STAGE_LABELS } from './labels';
import { formatAge, formatCost, reviewChips } from './model';

export interface JobCardProps {
  readonly job: FactoryJobView;
  readonly onOpen: (job: FactoryJobView) => void;
}

function CardMeta({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  const { item } = job;
  return (
    <div className="fx-card-meta">
      <span className="fx-card-source">{SOURCE_LABELS[item.source]}{item.source === 'issue' ? ` #${item.id}` : ''}</span>
      <span className="fx-card-stage">{STAGE_LABELS[job.stage]}</span>
      {job.risk && <span className={`fx-card-risk fx-risk-${job.risk}`}>Risk {job.risk}</span>}
      {job.round >= 1 && <span className="fx-card-round">Round {job.round}/{job.roundLimit}</span>}
    </div>
  );
}

function CardChips({ job }: Readonly<{ job: FactoryJobView }>): ReactElement | null {
  const reviews = reviewChips(job);
  if (!job.gate && reviews.length === 0) return null;
  return (
    <div className="fx-card-chips">
      {job.gate && <span className={`fx-chip fx-chip-gate fx-chip-${job.gate.toLowerCase()}`}>Gate {job.gate}</span>}
      {reviews.map(({ role, state }) => <span key={role} className={`fx-chip fx-chip-review fx-chip-${state.toLowerCase()}`}>{role} {state}</span>)}
    </div>
  );
}

function CardFoot({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  return (
    <div className="fx-card-foot">
      <span className="fx-card-cost">{formatCost(job.costUsd)}</span>
      <span className="fx-card-age">{formatAge(job.updatedAt, Date.now())}</span>
      {job.pr && <a className="fx-card-pr" href={job.pr.url} target="_blank" rel="noreferrer" onClick={event => event.stopPropagation()}>PR #{job.pr.number}</a>}
      {job.active && <span className="fx-card-active-mark">Active</span>}
    </div>
  );
}

export function JobCard({ job, onOpen }: Readonly<JobCardProps>): ReactElement {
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
      <CardChips job={job} />
      <CardFoot job={job} />
    </div>
  );
}
