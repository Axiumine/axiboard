// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page: its state, runner and commit, why it failed, the artifacts it keeps, the buttons that run, cancel,
// retry or erase it, and its log, read again while the job runs and kept in view at its end.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { relative } from '../../actions/run/format';
import { bytes, isActive, isFinished, plural, seconds, stateOf, took } from './format';
import { ACT_ICONS, Dotted, ErrorBlock, Loading, OpenOnGitlab, PICONS, PageHead, Status } from './parts';
import { LogView } from './LogView';
import { parseLog } from './ansi';
import type { PipelinesStore } from './store';
import type { Job, JobDetail } from './types';

const REASONS: Record<string, string | undefined> = {
  script_failure: 'The job script failed.',
  runner_system_failure: 'The runner failed while it ran the job.',
  stuck_or_timeout_failure: 'The job got stuck, or it ran past its time limit.',
  job_execution_timeout: 'The job ran past its time limit.',
  missing_dependency_failure: 'A job this one needs did not finish.',
  runner_unsupported: 'No runner supports what the job asks for.',
  stale_schedule: 'The job was scheduled too long ago to run.',
  archived_failure: 'The job is archived.',
  unmet_prerequisites: 'The job could not start: something it needs is missing.',
  scheduler_failure: 'The scheduler failed to assign the job to a runner.',
  data_integrity_failure: 'GitLab found a problem with the data of the job.',
  forward_deployment_failure: 'A newer deployment already went out.',
};

const reasonWords = (reason: string): string => REASONS[reason] ?? `The job failed: ${reason.replace(/_/g, ' ')}.`;

/** The buttons that act on the job: what its state allows. */
function Actions({ job, store }: Readonly<{ job: Job; store: PipelinesStore }>): ReactElement {
  // A job run again is a new job: its page opens.
  const edit = async (kind: string): Promise<void> => {
    const answer = await store.edit({ kind, jobId: job.id });
    if (answer.ok && answer.jobId && answer.jobId !== job.id) store.go({ kind: 'job', id: answer.jobId });
  };
  const eraseJobDialog = (kind: string, title: string, body: string, primaryLabel: string): void => store.openDialog({ kind: 'confirm', title, body, primaryLabel, danger: true, params: { kind, jobId: job.id } });
  const idle = !store.busy;
  return (
    <>
      {isActive(job.status) ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="cancel-job" disabled={!idle} onClick={() => void edit('cancel-job')}>
          Cancel job
        </button>
      ) : null}
      {job.status === 'manual' || job.status === 'scheduled' ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="play-job" disabled={!idle} onClick={() => void edit('play-job')}>
          {PICONS.refresh(11)}
          <span>Run job</span>
        </button>
      ) : null}
      {isFinished(job.status) ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="retry-job" disabled={!idle} onClick={() => void edit('retry-job')}>
          {PICONS.refresh(11)}
          <span>Retry</span>
        </button>
      ) : null}
      {isFinished(job.status) && !job.erasedAt ? (
        <button type="button" className="ws-btn ws-btn--sm ws-btn--danger" data-act="erase-job" disabled={!idle} onClick={() => eraseJobDialog('erase-job', 'Erase job?', 'This removes the log and the artifacts of the job. This cannot be undone.', 'Yes, erase this job')}>
          Erase
        </button>
      ) : null}
      <OpenOnGitlab url={job.webUrl} />
    </>
  );
}

function Artifacts({ job, store }: Readonly<{ job: Job; store: PipelinesStore }>): ReactElement | null {
  if (!job.artifacts.length && !job.hasArchive) return null;
  const confirmDelete = (): void =>
    store.openDialog({
      kind: 'confirm',
      title: 'Delete artifacts?',
      body: `Delete the artifacts of ${job.name}? They cannot be recovered.`,
      primaryLabel: 'Yes, delete the artifacts',
      danger: true,
      params: { kind: 'delete-artifacts', jobId: job.id },
    });
  return (
    <div className="act-section" data-section="artifacts">
      <div className="act-section-head">
        <h3>Artifacts</h3>
        {job.artifactsExpireAt ? <span className="act-subtle">Expire {relative(job.artifactsExpireAt, new Date())}</span> : null}
        {job.hasArchive ? (
          <button type="button" className="ws-btn ws-btn--sm" data-act="download-artifacts" onClick={() => void store.download('saveGitlabJobArtifacts', job.id, `${job.name}-artifacts`)}>
            {ACT_ICONS.download(12)}
            <span>Download</span>
          </button>
        ) : null}
        <button type="button" className="ws-btn ws-btn--sm ws-btn--danger" data-act="delete-artifacts" onClick={confirmDelete}>
          Delete
        </button>
      </div>
      <div className="act-table">
        {job.artifacts.map((file) => (
          <div key={`${file.fileType}/${file.filename}`} className="act-tr">
            <span className="act-mono">{file.filename}</span>
            <span className="act-subtle">{file.fileType}</span>
            <span className="act-subtle">{bytes(file.size)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** What is said under the name of a job: its state, stage, time, and when it was. */
function subOf(job: Job, now: Date): ReactElement {
  const time = took(job, now);
  const words = isActive(job.status) ? `for ${time}` : `in ${time}`;
  return <Dotted parts={[stateOf(job.status, job.allowFailure).label, job.stage, time && words, relative(job.finishedAt ?? job.startedAt ?? job.createdAt, now), job.queuedDuration !== null && `queued ${seconds(job.queuedDuration)}`]} />;
}

function Facts({ detail }: Readonly<{ detail: JobDetail }>): ReactElement {
  const { job, commit } = detail;
  return (
    <>
      {job.runner ? (
        <div className="act-subtle act-runner">
          Runner: {job.runner.description}
          {job.runner.shared ? ' (shared)' : ''}
          {job.tags.map((tag) => (
            <span key={tag}>
              {' '}
              <span className="act-label">{tag}</span>
            </span>
          ))}
        </div>
      ) : null}
      {commit ? (
        <div className="act-subtle act-runner">
          Commit {commit.shortId}: {commit.title}
          {commit.author ? ` by ${commit.author}` : ''}
        </div>
      ) : null}
      {job.failureReason && job.status === 'failed' ? (
        <div className="act-banner act-banner--warn" data-section="failure">
          <span>{reasonWords(job.failureReason)}</span>
        </div>
      ) : null}
    </>
  );
}

function Head({ detail, store }: Readonly<{ detail: JobDetail; store: PipelinesStore }>): ReactElement {
  const { job } = detail;
  return (
    <>
      <PageHead title={job.name} sub={subOf(job, new Date())} icon={<Status status={job.status} allowFailure={job.allowFailure} size={18} />} onBack={() => store.back()}>
        <Actions job={job} store={store} />
      </PageHead>
      <Facts detail={detail} />
    </>
  );
}

interface ToolsProps {
  id: number;
  store: PipelinesStore;
  text: string;
  search: string;
  setSearch: (text: string) => void;
  follow: boolean;
  setFollow: (on: boolean) => void;
}

function LogTools({ id, store, text, search, setSearch, follow, setFollow }: Readonly<ToolsProps>): ReactElement {
  const needle = search.toLowerCase();
  const hits = needle ? parseLog(text).filter((line) => line.text.toLowerCase().includes(needle)).length : 0;
  return (
    <div className="act-log-tools">
      <label className="pr-search act-search">
        {PICONS.search(12)}
        <input type="search" id="gitlab-log-search" placeholder="Search the log" aria-label="Search the log" autoComplete="off" spellCheck={false} value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <span className="act-subtle" id="gitlab-log-hits">
        {needle ? plural(hits, 'line') : ''}
      </span>
      <button type="button" className={`act-chip${follow ? ' is-on' : ''}`} data-act="follow" aria-pressed={follow} onClick={() => setFollow(!follow)}>
        Follow the end
      </button>
      <button type="button" className="ws-btn ws-btn--sm" data-act="download-log" onClick={() => void store.download('saveGitlabJobLog', id, `job-${id}`)}>
        {ACT_ICONS.download(12)}
        <span>Download log</span>
      </button>
    </div>
  );
}

/** A set with `index` put in or taken out. */
function flipped(set: ReadonlySet<number>, index: number): ReadonlySet<number> {
  const next = new Set(set);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  return next;
}

function Log({ id, detail, store }: Readonly<{ id: number; detail: JobDetail; store: PipelinesStore }>): ReactElement {
  const entry = store.slot(store.logs, id);
  const [search, setSearch] = useState('');
  const [toggled, setToggled] = useState<ReadonlySet<number>>(new Set());
  const [follow, setFollow] = useState(true);
  let body: ReactElement;
  if (entry.data) body = <LogView text={entry.data.text} follow={follow && isActive(detail.job.status)} search={search} toggled={toggled} onToggle={(index) => setToggled((was) => flipped(was, index))} onScrolledUp={() => setFollow(false)} truncated={entry.data.truncated} />;
  else if (entry.error)
    body = (
      <div className="act-step-live">
        {entry.error}{' '}
        <button type="button" className="act-link" data-act="retry-log" onClick={() => void store.loadLog(id)}>
          Try again
        </button>
      </div>
    );
  else body = <Loading text="Reading the log…" />;
  return (
    <>
      <LogTools id={id} store={store} text={entry.data?.text ?? ''} search={search} setSearch={setSearch} follow={follow} setFollow={setFollow} />
      {body}
    </>
  );
}

export function JobPage({ store, id }: Readonly<{ store: PipelinesStore; id: number }>): ReactElement {
  const entry = store.slot(store.jobs, id);
  const detail = entry.data;
  if (!detail) {
    if (entry.error)
      return (
        <>
          <PageHead title={`Job ${id}`} onBack={() => store.back()} />
          <ErrorBlock error={entry.error} code={entry.code} what="The job" onRetry={() => void store.loadJob(id)} />
        </>
      );
    return (
      <>
        <PageHead title={`Job ${id}`} onBack={() => store.back()} />
        <Loading text="Reading the job…" />
      </>
    );
  }
  return (
    <>
      <Head detail={detail} store={store} />
      <Artifacts job={detail.job} store={store} />
      <Log key={id} id={id} detail={detail} store={store} />
    </>
  );
}
