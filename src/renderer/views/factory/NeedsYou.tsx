// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The inbox: the jobs that wait for the user, each with its question and the
// actions that fit it.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView, HumanAction } from '../../../common/factory/types';
import { Composer } from './Composer';
import { useFactoryActions } from './job-actions';
import { REASON_LABELS, SOURCE_LABELS } from './labels';
import { needsYou } from './model';

export interface NeedsYouProps {
  readonly projectId: string;
  readonly jobs: readonly FactoryJobView[];
  readonly onOpen: (job: FactoryJobView) => void;
}

type Mode = 'answer' | 'feedback' | 'reject';

const COMPOSERS: Readonly<Record<Mode, { label: string; submit: string }>> = {
  answer: { label: 'Your answer', submit: 'Send' },
  feedback: { label: 'What should change?', submit: 'Send feedback' },
  reject: { label: 'Why reject it?', submit: 'Reject' },
};

function actionOf(mode: Mode, text: string): HumanAction {
  if (mode === 'answer') return { op: 'answer', text };
  return mode === 'feedback' ? { op: 'feedback', text } : { op: 'reject', reason: text };
}

function reasonOf(job: FactoryJobView): string {
  if (job.stage === 'needs-info') return 'Question';
  return job.humanReason ? REASON_LABELS[job.humanReason] : 'Needs you';
}

interface RowActionsProps {
  readonly job: FactoryJobView;
  readonly busy: boolean;
  readonly onMode: (mode: Mode) => void;
  readonly onDirect: (action: HumanAction) => void;
  readonly onOpen: (job: FactoryJobView) => void;
}

function RowActions({ job, busy, onMode, onDirect, onOpen }: Readonly<RowActionsProps>): ReactElement {
  const human = job.stage === 'needs-human';
  const button = (label: string, run: () => void): ReactElement => <button type="button" className="fx-btn" disabled={busy} onClick={run}>{label}</button>;
  return (
    <div className="fx-row-actions">
      {job.stage === 'needs-info' && button('Answer', () => onMode('answer'))}
      {human && job.humanReason === 'spec-review' && button('Approve spec', () => onDirect({ op: 'approve-spec' }))}
      {human && job.humanReason === 'error' && button('Retry', () => onDirect({ op: 'retry' }))}
      {human && button('Feedback', () => onMode('feedback'))}
      {button('Reject', () => onMode('reject'))}
      {button('Open', () => onOpen(job))}
      {job.pr && <a className="fx-row-pr" href={job.pr.url} target="_blank" rel="noreferrer">Open PR</a>}
    </div>
  );
}

function NeedsYouRow({ projectId, job, onOpen }: Readonly<{ projectId: string; job: FactoryJobView; onOpen: (job: FactoryJobView) => void }>): ReactElement {
  const [mode, setMode] = useState<Mode | null>(null);
  const { busy, error, runJob } = useFactoryActions(projectId);
  const send = async (text: string): Promise<void> => {
    if (mode && await runJob(job.id, actionOf(mode, text))) setMode(null);
  };
  return (
    <li className="fx-row" data-job={job.id}>
      <div className="fx-row-head">
        <span className="fx-row-source">{SOURCE_LABELS[job.item.source]}</span>
        <span className="fx-row-title">{job.item.title}</span>
        <span className="fx-row-reason">{reasonOf(job)}</span>
      </div>
      <div className="fx-row-question">{job.question ?? job.error}</div>
      {mode
        ? <Composer key={mode} label={COMPOSERS[mode].label} submitLabel={COMPOSERS[mode].submit} busy={busy} onSubmit={text => { void send(text); }} onCancel={() => setMode(null)} />
        : <RowActions job={job} busy={busy} onMode={setMode} onDirect={action => { void runJob(job.id, action); }} onOpen={onOpen} />}
      {error && <div className="fx-row-error" role="alert">{error}</div>}
    </li>
  );
}

export function NeedsYou({ projectId, jobs, onOpen }: Readonly<NeedsYouProps>): ReactElement | null {
  const waiting = needsYou(jobs);
  if (waiting.length === 0) return null;
  return (
    <section className="fx-needs" aria-label="Needs you">
      <h3 className="fx-section-head">Needs you <span className="fx-section-count">{waiting.length}</span></h3>
      <ul className="fx-needs-list">
        {waiting.map(job => <NeedsYouRow key={job.id} projectId={projectId} job={job} onOpen={onOpen} />)}
      </ul>
    </section>
  );
}
