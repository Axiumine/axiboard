// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The inbox: the jobs that wait for the user, each with its question and the actions that fit it, and the
// pull requests that are ready for review.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView, HumanAction } from '../../../common/factory/types';
import { Composer, forgetComposer } from './Composer';
import { useFactoryActions } from './job-actions';
import { REASON_LABELS, SOURCE_LABELS } from './labels';
import { Markdown } from './Markdown';
import { LocalMergeNote } from './LocalMergeNote';
import { canFeedback, isLocalReady, needsYou, prReady, readyGroupLabel, stageLabelOf } from './model';
import { useTabState } from './tab-state';
import { useJobFile } from './use-job-file';

export interface NeedsYouProps {
  readonly projectId: string;
  readonly jobs: readonly FactoryJobView[];
  readonly onOpen: (job: FactoryJobView) => void;
}

type Mode = 'answer' | 'feedback' | 'changes' | 'reject';

/** What sending changes at spec review does (the engine writes the spec again and asks for the approval again). */
const SPEC_HELP = 'The spec will be written again with your words, and you approve it before the build starts.';

const COMPOSERS: Readonly<Record<Mode, { label: string; submit: string }>> = {
  answer: { label: 'Your answer', submit: 'Send' },
  feedback: { label: 'What should change?', submit: 'Send feedback' },
  changes: { label: 'What should change in the spec?', submit: 'Send changes' },
  reject: { label: 'Why reject it?', submit: 'Reject' },
};

function actionOf(mode: Mode, text: string): HumanAction {
  if (mode === 'answer') return { op: 'answer', text };
  return mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text };
}

function reasonOf(job: FactoryJobView): string {
  if (job.stage === 'needs-info') return 'Question';
  if (job.stage === 'pr-ready') return isLocalReady(job) ? stageLabelOf(job) : 'Ready for review';
  return job.humanReason ? REASON_LABELS[job.humanReason] : 'Needs you';
}

const isSpecReview = (job: FactoryJobView): boolean => job.stage === 'needs-human' && job.humanReason === 'spec-review';

interface RowActionsProps {
  readonly job: FactoryJobView;
  readonly busy: boolean;
  readonly onMode: (mode: Mode) => void;
  readonly onDirect: (action: HumanAction) => void;
  readonly onOpen: (job: FactoryJobView) => void;
}

function RowActions({ job, busy, onMode, onDirect, onOpen }: Readonly<RowActionsProps>): ReactElement {
  const specReview = isSpecReview(job);
  const button = (label: string, run: () => void): ReactElement => <button type="button" className="fx-btn" disabled={busy} onClick={run}>{label}</button>;
  return (
    <div className="fx-row-actions">
      {job.stage === 'needs-info' && button('Answer', () => onMode('answer'))}
      {specReview && button('Approve spec', () => onDirect({ op: 'approve-spec' }))}
      {specReview && button('Ask for changes', () => onMode('changes'))}
      {job.stage === 'needs-human' && job.humanReason === 'error' && button('Retry', () => onDirect({ op: 'retry' }))}
      {!specReview && canFeedback(job) && button('Feedback', () => onMode('feedback'))}
      {button('Reject', () => onMode('reject'))}
      {button('Open', () => onOpen(job))}
      {job.pr && <a className="fx-row-pr" href={job.pr.url} target="_blank" rel="noreferrer">Open PR</a>}
    </div>
  );
}

/** The spec of a job that waits for its approval: closed until the user asks for it. */
function SpecPreview({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [open, setOpen] = useState(false);
  const answer = useJobFile(projectId, job.id, open ? 'spec.md' : null, job.updatedAt);
  let body: ReactElement | null = null;
  if (open) {
    if (answer === null) body = <div className="fx-file-note">Loading…</div>;
    else if ('error' in answer) body = <div className="fx-file-note fx-error" role="alert">{answer.error}</div>;
    else body = answer.text === null ? <div className="fx-file-note">The spec is not there.</div> : <Markdown text={answer.text} className="fx-file-markdown fx-spec-preview" />;
  }
  return (
    <div className="fx-spec">
      <button type="button" className="fx-link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the spec' : 'Show the spec'}</button>
      {body}
    </div>
  );
}

function questionOf(job: FactoryJobView): string | undefined {
  return job.stage === 'pr-ready' ? 'Ready for your review and merge.' : job.question ?? job.error;
}

function NeedsYouRow({ projectId, job, onOpen }: Readonly<{ projectId: string; job: FactoryJobView; onOpen: (job: FactoryJobView) => void }>): ReactElement {
  const [mode, setMode] = useTabState<Mode | null>(projectId, `row:${job.id}:mode`, null);
  const { busy, error, runJob } = useFactoryActions(projectId);
  const send = async (text: string): Promise<void> => {
    if (mode && await runJob(job.id, actionOf(mode, text))) {
      forgetComposer(projectId, `row:${job.id}:${mode}`);
      setMode(null);
    }
  };
  const help = mode === 'changes' ? { help: SPEC_HELP } : {};
  return (
    <li className="fx-row" data-job={job.id}>
      <div className="fx-row-head">
        <span className="fx-row-source">{SOURCE_LABELS[job.item.source]}</span>
        <span className="fx-row-title">{job.item.title}</span>
        <span className="fx-row-reason">{reasonOf(job)}</span>
      </div>
      {isLocalReady(job) ? <LocalMergeNote job={job} /> : <div className="fx-row-question">{questionOf(job)}</div>}
      {isSpecReview(job) && <SpecPreview projectId={projectId} job={job} />}
      {mode
        ? <Composer key={mode} projectId={projectId} slot={`row:${job.id}:${mode}`} label={COMPOSERS[mode].label} submitLabel={COMPOSERS[mode].submit} {...help} busy={busy} onSubmit={text => { void send(text); }} onCancel={() => setMode(null)} />
        : <RowActions job={job} busy={busy} onMode={setMode} onDirect={action => { void runJob(job.id, action); }} onOpen={onOpen} />}
      {error && <div className="fx-row-error" role="alert">{error}</div>}
    </li>
  );
}

function Part({ label, className, jobs, projectId, onOpen }: Readonly<{ label: string; className: string; jobs: readonly FactoryJobView[]; projectId: string; onOpen: NeedsYouProps['onOpen'] }>): ReactElement | null {
  if (jobs.length === 0) return null;
  return (
    <section className={className} aria-label={label}>
      <h3 className="fx-section-head">{label} <span className="fx-section-count">{jobs.length}</span></h3>
      <ul className="fx-needs-list">
        {jobs.map(job => <NeedsYouRow key={job.id} projectId={projectId} job={job} onOpen={onOpen} />)}
      </ul>
    </section>
  );
}

export function NeedsYou({ projectId, jobs, onOpen }: Readonly<NeedsYouProps>): ReactElement {
  // A job with no pull request waits for a merge by hand: the part is not about pull requests then.
  const ready = prReady(jobs);
  return (
    <>
      <Part label="Needs you" className="fx-needs" jobs={needsYou(jobs)} projectId={projectId} onOpen={onOpen} />
      <Part label={readyGroupLabel(ready)} className="fx-needs fx-ready" jobs={ready} projectId={projectId} onOpen={onOpen} />
    </>
  );
}
