// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side panel of one job: where it is, its files, and what the user can do to it.
import { Fragment } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { useGlobalEvent } from '../sidebar/owner-document';
import { Composer, forgetComposer } from './Composer';
import { useFactoryActions } from './job-actions';
import { JobFiles } from './JobFiles';
import { JobRuns } from './JobRuns';
import { LiveLog } from './LiveLog';
import { LocalMergeNote } from './LocalMergeNote';
import { isLocalReady } from '../../../../shared/src/factory-board-model';
import { COMPOSERS, DRAWER_ACTION_LABELS, builtOnClaude, builtOnNote, drawerActions, drawerLabel, factsOf, rejectedNote } from '../../../../shared/src/factory-job-actions';
import type { DrawerAction } from '../../../../shared/src/factory-job-actions';
import { useTabState } from './tab-state';

export interface JobDrawerProps {
  readonly projectId: string;
  readonly job: FactoryJobView;
  readonly onClose: () => void;
}

function Facts({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  return (
    <dl className="fx-facts">
      {factsOf(job).map((fact) => (
        <Fragment key={fact.label}>
          <dt>{fact.label}</dt>
          <dd className={fact.path ? 'fx-fact-path' : undefined}>
            {fact.url ? (
              <a href={fact.url} target="_blank" rel="noreferrer">
                {fact.value}
              </a>
            ) : (
              fact.value
            )}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** The builder's session button, and the provider that built the job when it is not Claude Code: only Claude Code sessions open in Axiboard. */
function BuilderSession({ job, busy, onOpen }: Readonly<{ job: FactoryJobView; busy: boolean; onOpen: () => void }>): ReactElement {
  const note = builtOnNote(job);
  return (
    <>
      {job.builderSessionId && (
        <button type="button" className="fx-btn" disabled={busy || !builtOnClaude(job)} title={builtOnClaude(job) ? undefined : 'Opens Claude Code sessions only'} onClick={onOpen}>
          Open session
        </button>
      )}
      {note === null ? null : <span className="fx-hint fx-builder-provider">{note}</span>}
    </>
  );
}

interface ActionComposerProps {
  projectId: string;
  jobId: string;
  mode: 'reject' | 'feedback';
  busy: boolean;
  send: (text: string) => Promise<void>;
  onCancel: () => void;
}

/** The box of the words that go with a reject or a feedback. */
function ActionComposer({ projectId, jobId, mode, busy, send, onCancel }: Readonly<ActionComposerProps>): ReactElement {
  return (
    <Composer
      key={mode}
      projectId={projectId}
      slot={`drawer:${jobId}:${mode}`}
      label={COMPOSERS[mode].label}
      submitLabel={COMPOSERS[mode].submit}
      busy={busy}
      onSubmit={(text) => {
        void send(text);
      }}
      onCancel={onCancel}
    />
  );
}

function Actions({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [mode, setMode] = useTabState<'reject' | 'feedback' | null>(projectId, `drawer:${job.id}:mode`, null);
  const { busy, error, run, runJob } = useFactoryActions(projectId);
  const actions = drawerActions(job);
  const button = (label: string, act: () => void): ReactElement => (
    <button key={label} type="button" className="fx-btn" disabled={busy} onClick={act}>
      {label}
    </button>
  );
  const send = async (text: string): Promise<void> => {
    if (mode !== null && (await runJob(job.id, mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text }))) {
      forgetComposer(projectId, `drawer:${job.id}:${mode}`);
      setMode(null);
    }
  };
  const buttons: Readonly<Record<DrawerAction, ReactElement>> = {
    stop: button(DRAWER_ACTION_LABELS.stop, () => {
      void runJob(job.id, { op: 'stop' });
    }),
    retry: button(drawerLabel(job, 'retry'), () => {
      void runJob(job.id, { op: 'retry' });
    }),
    feedback: button(DRAWER_ACTION_LABELS.feedback, () => setMode('feedback')),
    reject: button(DRAWER_ACTION_LABELS.reject, () => setMode('reject')),
  };
  return (
    <section className="fx-drawer-actions" aria-label="Actions">
      <div className="fx-row-actions">
        {actions.map((action) => buttons[action])}
        <BuilderSession
          job={job}
          busy={busy}
          onOpen={() => {
            void run({ op: 'open-session', jobId: job.id });
          }}
        />
      </div>
      {mode !== null && <ActionComposer projectId={projectId} jobId={job.id} mode={mode} busy={busy} send={send} onCancel={() => setMode(null)} />}
      {error && (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}

/** Escape closes one layer: not the drawer when a dialog is open over it, nor while the user types in a field of it. */
function closesDrawer(event: Event & Partial<KeyboardEvent>): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('input, textarea, select')) return false;
  return (target?.ownerDocument ?? document).querySelector('.fx-overlay') === null;
}

export function JobDrawer({ projectId, job, onClose }: Readonly<JobDrawerProps>): ReactElement {
  useGlobalEvent('document', 'keydown', (event) => {
    if (closesDrawer(event)) onClose();
  });
  return (
    <aside className="fx-drawer" aria-label={job.item.title}>
      <header className="fx-drawer-top">
        <h3 className="fx-drawer-title">{job.item.title}</h3>
        <button type="button" className="fx-btn fx-drawer-close" onClick={onClose}>
          Close
        </button>
      </header>
      {rejectedNote(job) === null ? null : <div className="fx-drawer-reason fx-hint">{rejectedNote(job)}</div>}
      <Facts job={job} />
      <JobRuns job={job} />
      {isLocalReady(job) ? <LocalMergeNote job={job} /> : null}
      <Actions projectId={projectId} job={job} />
      <LiveLog projectId={projectId} job={job} />
      <JobFiles projectId={projectId} job={job} />
    </aside>
  );
}
