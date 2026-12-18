// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side panel of one job: where it is, its files, and what the user can do to it.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView, FactoryStage } from '../../../common/factory/types';
import { useGlobalEvent } from '../sidebar/owner-document';
import { Composer } from './Composer';
import { useFactoryActions } from './job-actions';
import { JobFiles } from './JobFiles';
import { LEVEL_LABELS, STAGE_LABELS } from './labels';
import { LiveLog } from './LiveLog';
import { canFeedback, formatCost } from './model';

export interface JobDrawerProps {
  readonly projectId: string;
  readonly job: FactoryJobView;
  readonly onClose: () => void;
}

const FINAL_STAGES: readonly FactoryStage[] = ['merged', 'rejected', 'stopped'];

function Facts({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  return (
    <dl className="fx-facts">
      <dt>Stage</dt><dd>{STAGE_LABELS[job.stage]}</dd>
      <dt>Level</dt><dd>{LEVEL_LABELS[job.level]}</dd>
      <dt>Folder</dt><dd className="fx-fact-path">{job.folder}</dd>
      {job.branch && <><dt>Branch</dt><dd className="fx-fact-path">{job.branch}</dd></>}
      {job.pr && <><dt>Pull request</dt><dd><a href={job.pr.url} target="_blank" rel="noreferrer">PR #{job.pr.number}</a></dd></>}
      <dt>Cost</dt><dd>{formatCost(job.costUsd)}</dd>
    </dl>
  );
}

const COMPOSERS = {
  reject: { label: 'Why reject it?', submit: 'Reject' },
  feedback: { label: 'What should change?', submit: 'Send feedback' },
} as const;

function Actions({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [mode, setMode] = useState<keyof typeof COMPOSERS | null>(null);
  const { busy, error, run, runJob } = useFactoryActions(projectId);
  const open = !FINAL_STAGES.includes(job.stage);
  const retry = (job.stage === 'needs-human' && job.humanReason === 'error') || job.stage === 'stopped';
  const button = (label: string, act: () => void): ReactElement => <button type="button" className="fx-btn" disabled={busy} onClick={act}>{label}</button>;
  const send = async (text: string): Promise<void> => {
    if (mode !== null && await runJob(job.id, mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text })) setMode(null);
  };
  return (
    <section className="fx-drawer-actions" aria-label="Actions">
      <div className="fx-row-actions">
        {open && button('Stop', () => { void runJob(job.id, { op: 'stop' }); })}
        {retry && button('Retry', () => { void runJob(job.id, { op: 'retry' }); })}
        {canFeedback(job) && button('Feedback', () => setMode('feedback'))}
        {open && button('Reject', () => setMode('reject'))}
        {job.builderSessionId && button('Open session', () => { void run({ op: 'open-session', jobId: job.id }); })}
      </div>
      {mode !== null && <Composer key={mode} label={COMPOSERS[mode].label} submitLabel={COMPOSERS[mode].submit} busy={busy} onSubmit={text => { void send(text); }} onCancel={() => setMode(null)} />}
      {error && <div className="fx-error" role="alert">{error}</div>}
    </section>
  );
}

export function JobDrawer({ projectId, job, onClose }: Readonly<JobDrawerProps>): ReactElement {
  useGlobalEvent('document', 'keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape') onClose();
  });
  return (
    <aside className="fx-drawer" aria-label={job.item.title}>
      <header className="fx-drawer-top">
        <h3 className="fx-drawer-title">{job.item.title}</h3>
        <button type="button" className="fx-btn fx-drawer-close" onClick={onClose}>Close</button>
      </header>
      <Facts job={job} />
      <Actions projectId={projectId} job={job} />
      <LiveLog projectId={projectId} job={job} />
      <JobFiles projectId={projectId} job={job} />
    </aside>
  );
}
