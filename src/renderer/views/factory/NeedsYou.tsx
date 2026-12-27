// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The inbox: the jobs that wait for the user, each with its question and the actions that fit it, and the
// pull requests that are ready for review.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { FactoryJobView, HumanAction } from '../../../common/factory/types';
import { Composer, forgetComposer } from './Composer';
import { useFactoryActions } from './job-actions';
import { SOURCE_LABELS } from '../../../../shared/src/factory-labels';
import { Markdown } from './Markdown';
import { LocalMergeNote } from './LocalMergeNote';
import { isLocalReady, needsYou, prReady, readyGroupLabel } from '../../../../shared/src/factory-board-model';
import { COMPOSERS, OPEN_LABEL, ROW_ACTION_LABELS, SPEC_HELP, SPEC_LABELS, isSpecReview, questionOf, reasonOf, rowActions, specToggleLabel, wordsOf } from '../../../../shared/src/factory-job-actions';
import type { AskPlace, ComposerMode, RowAction } from '../../../../shared/src/factory-job-actions';
import { FILE_NOTES } from '../../../../shared/src/factory-log-text';
import { forgetWantedAsk, modeKey, wantedAsk } from './pending-job';
import { keepTabState, useTabState } from './tab-state';
import { useJobFile } from './use-job-file';

export interface NeedsYouProps {
  readonly projectId: string;
  readonly jobs: readonly FactoryJobView[];
  readonly onOpen: (job: FactoryJobView) => void;
}

type Mode = ComposerMode;

interface RowActionsProps {
  readonly job: FactoryJobView;
  readonly busy: boolean;
  readonly onMode: (mode: Mode) => void;
  readonly onDirect: (action: HumanAction) => void;
  readonly onOpen: (job: FactoryJobView) => void;
}

function RowActions({ job, busy, onMode, onDirect, onOpen }: Readonly<RowActionsProps>): ReactElement {
  const button = (label: string, run: () => void): ReactElement => (
    <button key={label} type="button" className="fx-btn" disabled={busy} onClick={run}>
      {label}
    </button>
  );
  const buttons: Readonly<Record<RowAction, ReactElement>> = {
    answer: button(ROW_ACTION_LABELS.answer, () => onMode('answer')),
    'approve-spec': button(ROW_ACTION_LABELS['approve-spec'], () => onDirect({ op: 'approve-spec' })),
    changes: button(ROW_ACTION_LABELS.changes, () => onMode('changes')),
    retry: button(ROW_ACTION_LABELS.retry, () => onDirect({ op: 'retry' })),
    feedback: button(ROW_ACTION_LABELS.feedback, () => onMode('feedback')),
    reject: button(ROW_ACTION_LABELS.reject, () => onMode('reject')),
  };
  return (
    <div className="fx-row-actions">
      {rowActions(job).map((action) => buttons[action])}
      {button(OPEN_LABEL, () => onOpen(job))}
      {job.pr && (
        <a className="fx-row-pr" href={job.pr.url} target="_blank" rel="noreferrer">
          Open PR
        </a>
      )}
    </div>
  );
}

type SpecProps = Readonly<{
  projectId: string;
  job: FactoryJobView;
  /** For the one a widget of the Overview asked for, which starts open: it is there, or why it is not. */
  onRead: (() => void) | undefined;
}>;

/** The spec of a job that waits for its approval: closed until the user asks for it, here or in the Overview. */
function SpecPreview({ projectId, job, onRead }: SpecProps): ReactElement {
  const [open, setOpen] = useState(onRead !== undefined);
  const answer = useJobFile(projectId, job.id, open ? 'spec.md' : null, job.updatedAt);
  const isRead = open && answer !== null;
  useEffect(() => {
    if (isRead) onRead?.();
  }, [isRead, onRead]);
  let body: ReactElement | null = null;
  if (open) {
    if (answer === null) body = <div className="fx-file-note">{FILE_NOTES.loading}</div>;
    else if ('error' in answer)
      body = (
        <div className="fx-file-note fx-error" role="alert">
          {answer.error}
        </div>
      );
    else body = answer.text === null ? <div className="fx-file-note">{SPEC_LABELS.missing}</div> : <Markdown text={answer.text} className="fx-file-markdown fx-spec-preview" />;
  }
  return (
    <div className="fx-spec">
      <button type="button" className="fx-link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {specToggleLabel(open)}
      </button>
      {body}
    </div>
  );
}

interface Asked {
  at: AskPlace | null;
  row: RefObject<HTMLLIElement | null>;
  show: () => void;
}

/**
 * The entry a widget asked for comes into sight, with the box of its answer ready to write in; `show` does it again when its
 * spec, which is read after, makes it higher. The others stay where they are.
 */
function useAsked(projectId: string, jobId: string): Asked {
  const row = useRef<HTMLLIElement>(null);
  const [at] = useState(() => {
    const asked = wantedAsk(projectId, jobId);
    // Only now: the box of an entry that is never drawn must not be found open another day.
    if (asked === 'answer') keepTabState(projectId, modeKey(jobId), 'answer');
    return asked;
  });
  const show = useCallback((): void => {
    row.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    if (!at) return;
    forgetWantedAsk(projectId);
    // A box with words in it does not take the focus by itself.
    if (at === 'answer') row.current?.querySelector('textarea')?.focus({ preventScroll: true });
    show();
  }, [at, projectId, show]);
  return { at, row, show };
}

interface RowComposerProps {
  readonly projectId: string;
  readonly jobId: string;
  readonly mode: Mode;
  readonly busy: boolean;
  readonly send: (text: string) => Promise<void>;
  readonly onCancel: () => void;
}

/** The box of the words an action of a row needs. */
function RowComposer({ projectId, jobId, mode, busy, send, onCancel }: RowComposerProps): ReactElement {
  const help = mode === 'changes' ? { help: SPEC_HELP } : {};
  return (
    <Composer
      key={mode}
      projectId={projectId}
      slot={`row:${jobId}:${mode}`}
      label={COMPOSERS[mode].label}
      submitLabel={COMPOSERS[mode].submit}
      {...help}
      busy={busy}
      onSubmit={(text) => {
        void send(text);
      }}
      onCancel={onCancel}
    />
  );
}

function NeedsYouRow({ projectId, job, onOpen }: Readonly<{ projectId: string; job: FactoryJobView; onOpen: (job: FactoryJobView) => void }>): ReactElement {
  // Before the mode: it opens the box that was asked for.
  const { at, row, show } = useAsked(projectId, job.id);
  const [mode, setMode] = useTabState<Mode | null>(projectId, modeKey(job.id), null);
  const { busy, error, runJob } = useFactoryActions(projectId);
  const send = async (text: string): Promise<void> => {
    if (mode && (await runJob(job.id, wordsOf(mode, text)))) {
      forgetComposer(projectId, `row:${job.id}:${mode}`);
      setMode(null);
    }
  };
  return (
    <li ref={row} className="fx-row" data-job={job.id}>
      <div className="fx-row-head">
        <span className="fx-row-source">{SOURCE_LABELS[job.item.source]}</span>
        <span className="fx-row-title">{job.item.title}</span>
        <span className="fx-row-reason">{reasonOf(job)}</span>
      </div>
      {isLocalReady(job) ? <LocalMergeNote job={job} /> : <div className="fx-row-question">{questionOf(job)}</div>}
      {isSpecReview(job) && <SpecPreview projectId={projectId} job={job} onRead={at === 'spec' ? show : undefined} />}
      {mode ? (
        <RowComposer projectId={projectId} jobId={job.id} mode={mode} busy={busy} send={send} onCancel={() => setMode(null)} />
      ) : (
        <RowActions
          job={job}
          busy={busy}
          onMode={setMode}
          onDirect={(action) => {
            void runJob(job.id, action);
          }}
          onOpen={onOpen}
        />
      )}
      {error && (
        <div className="fx-row-error" role="alert">
          {error}
        </div>
      )}
    </li>
  );
}

function Part({ label, className, jobs, projectId, onOpen }: Readonly<{ label: string; className: string; jobs: readonly FactoryJobView[]; projectId: string; onOpen: NeedsYouProps['onOpen'] }>): ReactElement | null {
  if (jobs.length === 0) return null;
  return (
    <section className={className} aria-label={label}>
      <h3 className="fx-section-head">
        {label} <span className="fx-section-count">{jobs.length}</span>
      </h3>
      <ul className="fx-needs-list">
        {jobs.map((job) => (
          <NeedsYouRow key={job.id} projectId={projectId} job={job} onOpen={onOpen} />
        ))}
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
