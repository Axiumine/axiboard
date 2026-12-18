// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side panel of one job: where it is, its files, and what the user can do to it.
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { useGlobalEvent } from '../sidebar/owner-document';
import { Composer, forgetComposer } from './Composer';
import { useFactoryActions } from './job-actions';
import { JobFiles } from './JobFiles';
import { JobRuns } from './JobRuns';
import { LEVEL_LABELS, PROVIDER_LABELS } from './labels';
import { LiveLog } from './LiveLog';
import { LocalMergeNote } from './LocalMergeNote';
import { FINAL_STAGES, canFeedback, isLocalReady, jobCostText, stageLabelOf } from './model';
import { useTabState } from './tab-state';

export interface JobDrawerProps {
  readonly projectId: string;
  readonly job: FactoryJobView;
  readonly onClose: () => void;
}

function Facts({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  return (
    <dl className="fx-facts">
      <dt>Stage</dt><dd>{stageLabelOf(job)}</dd>
      <dt>Level</dt><dd>{LEVEL_LABELS[job.level]}</dd>
      <dt>Folder</dt><dd className="fx-fact-path">{job.folder}</dd>
      {job.branch && <><dt>Branch</dt><dd className="fx-fact-path">{job.branch}</dd></>}
      {job.pr && <><dt>Pull request</dt><dd><a href={job.pr.url} target="_blank" rel="noreferrer">PR #{job.pr.number}</a></dd></>}
      <dt>Cost</dt><dd>{jobCostText(job)}</dd>
    </dl>
  );
}

const COMPOSERS = {
  reject: { label: 'Why reject it?', submit: 'Reject' },
  feedback: { label: 'What should change?', submit: 'Send feedback' },
} as const;

/** The builder's session button, and the provider that built the job when it is not Claude Code: only Claude Code sessions open in Axiboard. */
function BuilderSession({ job, busy, onOpen }: Readonly<{ job: FactoryJobView; busy: boolean; onOpen: () => void }>): ReactElement {
  const builder = job.builderProvider ?? 'claude';
  return (
    <>
      {job.builderSessionId && (
        <button type="button" className="fx-btn" disabled={busy || builder !== 'claude'} title={builder === 'claude' ? undefined : 'Opens Claude Code sessions only'} onClick={onOpen}>
          Open session
        </button>
      )}
      {builder === 'claude' ? null : <span className="fx-hint fx-builder-provider">Built on {PROVIDER_LABELS[builder]}</span>}
    </>
  );
}

function Actions({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [mode, setMode] = useTabState<keyof typeof COMPOSERS | null>(projectId, `drawer:${job.id}:mode`, null);
  const { busy, error, run, runJob } = useFactoryActions(projectId);
  const open = !FINAL_STAGES.includes(job.stage);
  const retry = (job.stage === 'needs-human' && job.humanReason === 'error') || job.stage === 'stopped';
  const button = (label: string, act: () => void): ReactElement => <button type="button" className="fx-btn" disabled={busy} onClick={act}>{label}</button>;
  const send = async (text: string): Promise<void> => {
    if (mode !== null && await runJob(job.id, mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text })) {
      forgetComposer(projectId, `drawer:${job.id}:${mode}`);
      setMode(null);
    }
  };
  return (
    <section className="fx-drawer-actions" aria-label="Actions">
      <div className="fx-row-actions">
        {open && button('Stop', () => { void runJob(job.id, { op: 'stop' }); })}
        {retry && button('Retry', () => { void runJob(job.id, { op: 'retry' }); })}
        {canFeedback(job) && button('Feedback', () => setMode('feedback'))}
        {(open || job.stage === 'stopped') && button('Reject', () => setMode('reject'))}
        <BuilderSession job={job} busy={busy} onOpen={() => { void run({ op: 'open-session', jobId: job.id }); }} />
      </div>
      {mode !== null && <Composer key={mode} projectId={projectId} slot={`drawer:${job.id}:${mode}`} label={COMPOSERS[mode].label} submitLabel={COMPOSERS[mode].submit} busy={busy} onSubmit={text => { void send(text); }} onCancel={() => setMode(null)} />}
      {error && <div className="fx-error" role="alert">{error}</div>}
    </section>
  );
}

/** Escape closes one layer: not the drawer when a dialog is open over it, nor while the user types in a field of it. */
function closesDrawer(event: KeyboardEvent): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('input, textarea, select')) return false;
  return (target?.ownerDocument ?? document).querySelector('.fx-overlay') === null;
}

export function JobDrawer({ projectId, job, onClose }: Readonly<JobDrawerProps>): ReactElement {
  useGlobalEvent('document', 'keydown', (event) => {
    if (closesDrawer(event as KeyboardEvent)) onClose();
  });
  return (
    <aside className="fx-drawer" aria-label={job.item.title}>
      <header className="fx-drawer-top">
        <h3 className="fx-drawer-title">{job.item.title}</h3>
        <button type="button" className="fx-btn fx-drawer-close" onClick={onClose}>Close</button>
      </header>
      {job.stage === 'rejected' && job.question ? <div className="fx-drawer-reason fx-hint">Rejected: {job.question}</div> : null}
      <Facts job={job} />
      <JobRuns job={job} />
      {isLocalReady(job) ? <LocalMergeNote job={job} /> : null}
      <Actions projectId={projectId} job={job} />
      <LiveLog projectId={projectId} job={job} />
      <JobFiles projectId={projectId} job={job} />
    </aside>
  );
}
