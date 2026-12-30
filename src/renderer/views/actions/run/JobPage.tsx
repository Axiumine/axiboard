// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page: its head, the annotations, the search box and the steps, each
// opening on its log (actions-run-view.js: actJobHeadHtml, actStepsHtml,
// actLogHtml), as React with the legacy markup.
import * as React from 'react';
import { maybe } from '../../../../common/maybe';
import { PICONS, StateIcon } from './icons';
import { AM, relative } from './format';
import { Annotations, LinkTools } from './RunPage';
import type { OnAct } from './RunPage';
import type { Annotation, JobInfo, RunInfo, StepLog } from './types';

const LOG_LINES_SHOWN = 4000; // of a long log: its end, as GitHub opens a running job's last lines

/** "Running for 2m", or "Succeeded 3 days ago in 4m". */
function headWords(job: JobInfo, now: Date): string {
  const state = AM.runState(job.status, job.conclusion);
  const took = AM.formatDuration(AM.durationMs(job.startedAt, job.completedAt, now.getTime()));
  if (AM.isActive(job.status)) {
    const lasting = took ? ` for ${took}` : '';
    return `${state.verb}${lasting}`;
  }
  const lasted = took ? ` in ${took}` : '';
  return `${state.verb} ${relative(job.completedAt || job.startedAt || job.createdAt, now)}${lasted}`;
}

function RunnerLine({ job }: Readonly<{ job: JobInfo }>): React.ReactElement {
  return (
    <div className="act-subtle act-runner">
      Runner: {job.runnerName}
      {job.runnerGroup ? ` · ${job.runnerGroup}` : ''}
      {job.labels.length ? (
        <>
          {' '}
          ·{' '}
          {job.labels.map((l, i) => (
            <React.Fragment key={i}>
              {i ? ' ' : ''}
              <span className="act-label">{l}</span>
            </React.Fragment>
          ))}
        </>
      ) : null}
    </div>
  );
}

export function JobHead({ job, run, canWrite, now, onAct }: Readonly<{ job: JobInfo; run: RunInfo | null; canWrite: boolean; now: Date; onAct: OnAct }>): React.ReactElement {
  const state = AM.runState(job.status, job.conclusion);
  const rerun = canWrite && !AM.isActive(job.status) && run && !AM.isActive(run.status);
  return (
    <>
      <div className="act-page-head">
        <div className="act-page-title">
          <button type="button" className="act-back act-back--inline" data-act="back" title="Back" aria-label="Back" onClick={onAct}>
            {PICONS.back(12)}
          </button>
          <StateIcon state={state} size={18} />
          <div>
            <h2>{job.name}</h2>
            <div className="act-subtle">{headWords(job, now)}</div>
          </div>
        </div>
        <div className="act-page-actions">
          {rerun ? (
            <button type="button" className="ws-btn ws-btn--sm" data-act="rerun-job" data-id={job.id} onClick={onAct}>
              {PICONS.refresh(11)}
              <span>Re-run this job</span>
            </button>
          ) : null}
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="job-more" title="Log options" aria-label="Log options" onClick={onAct}>
            {PICONS.gear(13)}
          </button>
          <LinkTools url={job.url} label={job.name} onAct={onAct} />
        </div>
      </div>
      {job.runnerName ? <RunnerLine job={job} /> : null}
    </>
  );
}

/** Words of the search, marked in a line (actMark). The mark Enter went to gets is-current from the view, after the paint. */
function Marked({ text, search }: Readonly<{ text: string; search: string }>): React.ReactElement {
  if (!search) return <>{text}</>;
  // eslint-disable-next-line security/detect-non-literal-regexp -- the search is escaped here, so it is matched as plain text
  const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(
      <mark key={m.index} className="act-hit">
        {m[0]}
      </mark>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

interface LogProps {
  text: string;
  stepKey: string;
  open: Set<number>;
  timestamps: boolean;
  search: string;
  onAct: OnAct;
}

type LogLine = ReturnType<typeof AM.logLines>[number];

/** The lines the search finds, and the groups ("g<line>") that hold one. */
function searchHits(lines: LogLine[], needle: string): Set<number | string> {
  const hits = new Set<number | string>();
  if (needle)
    lines.forEach((line, i) => {
      if (line.text.toLowerCase().includes(needle)) {
        hits.add(i);
        if (line.group !== null) hits.add(`g${line.group}`);
      }
    });
  return hits;
}

type ShownLog = Omit<LogProps, 'text'> & { hits: Set<number | string> };

function logLine(line: LogLine, i: number, { stepKey, open, timestamps, search, onAct, hits }: ShownLog): React.ReactElement {
  const num = <span className="act-log-num">{i + 1}</span>;
  const time = timestamps ? (
    <span className="act-log-time" title={line.time || ''}>
      {AM.logTime(line.time)}
    </span>
  ) : null;
  const body = <Marked text={line.text} search={search} />;
  if (line.kind === 'group') {
    const isOpen = open.has(i) || hits.has(`g${i}`);
    return (
      <div key={i} className={`act-log-line act-log--group${isOpen ? ' is-open' : ''}`} data-act="log-group" data-step-key={stepKey} data-line={i} onClick={onAct}>
        {num}
        {time}
        <span className="act-log-text">
          {isOpen ? '▾' : '▸'} {body}
        </span>
      </div>
    );
  }
  const kind = line.kind === 'plain' ? '' : ` act-log--${line.kind}`;
  return (
    <div key={i} className={`act-log-line${kind}${line.group !== null ? ' act-log--in-group' : ''}${hits.has(i) ? ' is-hit' : ''}`}>
      {num}
      {time}
      <span className="act-log-text">{body}</span>
    </div>
  );
}

/** A step's log: numbered lines, GitHub's marks coloured, each ##[group] a line that opens on its lines. Of a very long log, the end. */
export function Log({ text, ...rest }: Readonly<LogProps>): React.ReactElement {
  const lines = AM.logLines(text);
  const hits = searchHits(lines, rest.search.toLowerCase());
  const shown: ShownLog = { ...rest, hits };
  const start = Math.max(0, lines.length - LOG_LINES_SHOWN);
  const out: React.ReactElement[] = [];
  if (start > 0)
    out.push(
      <div key="note" className="act-log-note">
        The first {start.toLocaleString('en-US')} lines are left out. Download the log for all of it.
      </div>,
    );
  lines.slice(start).forEach((line, offset) => {
    if (line.group !== null && !rest.open.has(line.group) && !hits.has(`g${line.group}`)) return;
    out.push(logLine(line, start + offset, shown));
  });
  return <>{out}</>;
}

export interface StepsProps {
  job: JobInfo;
  open: Set<number>;
  logs: Map<string, StepLog>;
  folded: Map<string, Set<number>>;
  timestamps: boolean;
  search: string;
  now: Date;
  onAct: OnAct;
}

const Loading = ({ text }: Readonly<{ text: string }>) => (
  <div className="git-loading act-loading">
    <span className="git-loading-dot" />
    {text}
  </div>
);

type Step = JobInfo['steps'][number];
type StepState = ReturnType<typeof AM.runState>;

/** A step that has not finished has no log yet. */
function StepUnfinished({ job, state, onAct }: Readonly<{ job: JobInfo; state: StepState; onAct: OnAct }>): React.ReactElement {
  const running = state.bucket === 'running';
  return (
    <div className="act-step-live">
      <StateIcon state={state} size={12} />
      <span>{running ? 'This step is running. GitHub gives its log once it has finished.' : 'This step has not started yet.'}</span>
      {running && job.url ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="link-view" data-url={job.url} data-title={job.name} onClick={onAct}>
          Follow live on GitHub
        </button>
      ) : null}
    </div>
  );
}

/** What an open step holds: its log, or why there is none to show. */
function StepBody({ job, step, state, logs, folded, timestamps, search, onAct }: Readonly<StepsProps & { step: Step; state: StepState }>): React.ReactElement {
  const key = `${job.id}/${step.number}`;
  const entry = logs.get(key);
  if (step.status !== 'completed') return <StepUnfinished job={job} state={state} onAct={onAct} />;
  if (!entry || 'loading' in entry) return <Loading text="Reading the log…" />;
  if ('error' in entry) {
    const words = entry.pending ? AM.missingStepLog(AM.isActive(job.status)) : entry.error;
    return (
      <div className="act-step-live">
        {words}{' '}
        <button type="button" className="act-link" data-act="step-log-retry" data-step={step.number} onClick={onAct}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="act-log" data-step-log={key}>
      {entry.truncated ? <div className="act-log-note">Only the end of the log is shown.</div> : null}
      <Log text={entry.text} stepKey={key} open={folded.get(key) || new Set()} timestamps={timestamps} search={search} onAct={onAct} />
    </div>
  );
}

function StepRow(props: Readonly<StepsProps & { step: Step }>): React.ReactElement {
  const { step, open, now, onAct } = props;
  const state = AM.runState(step.status, step.conclusion);
  const isOpen = open.has(step.number);
  const took = AM.formatDuration(AM.durationMs(step.startedAt, step.completedAt, now.getTime()));
  return (
    <div className={`act-step${isOpen ? ' is-open' : ''}`}>
      <button type="button" className="act-step-row" data-act="step-toggle" data-step={step.number} aria-expanded={isOpen} onClick={onAct}>
        <span className="act-step-chevron">{PICONS.chevronRight(10)}</span>
        <StateIcon state={state} size={13} />
        <span className="act-step-name">{step.name}</span>
        <span className="act-step-time">{took}</span>
      </button>
      {isOpen ? <StepBody {...props} state={state} /> : null}
    </div>
  );
}

function noStepsWords(job: JobInfo): string {
  if (AM.runState(job.status, job.conclusion).bucket === 'skipped') return 'This job was skipped: it ran no steps.';
  return AM.isActive(job.status) ? 'This job has not started its steps yet.' : 'This job has no steps.';
}

export function Steps(props: Readonly<StepsProps>): React.ReactElement {
  const { job } = props;
  if (!(maybe(job.steps) || []).length) return <div className="act-step-live">{noStepsWords(job)}</div>;
  return (
    <>
      {job.steps.map((step) => (
        <StepRow key={step.number} {...props} step={step} />
      ))}
    </>
  );
}

export interface JobPageProps extends StepsProps {
  run: RunInfo | null;
  canWrite: boolean;
  jobAnnotations: Annotation[];
  searchRef: React.RefObject<HTMLInputElement | null>;
  onSearchText: (text: string) => void;
  onSearchKey: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  hitsLabel: string;
}

/** The job page: head, annotations, the log tools and the steps. */
export function JobPage(props: Readonly<JobPageProps>): React.ReactElement {
  const { job, run, canWrite, jobAnnotations, searchRef, onSearchText, onSearchKey, hitsLabel, now, onAct } = props;
  // The box is as typed (legacy: the input is made once per page, its attribute stays what it was then).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the text as it was when this job came on screen: what is typed later is the field's own
  const initialSearch = React.useMemo(() => props.search, [job.id]);
  return (
    <>
      <JobHead job={job} run={run} canWrite={canWrite} now={now} onAct={onAct} />
      <Annotations byJob={{ [job.id]: maybe(jobAnnotations) || [] }} jobs={[job]} sha={job.sha} onAct={onAct} />
      <div className="act-log-tools">
        <label className="pr-search act-search">
          {PICONS.search(12)}
          <input key={job.id} type="search" id="act-log-search" placeholder="Search logs" autoComplete="off" spellCheck={false} aria-label="Search the logs of the steps shown" defaultValue={initialSearch} ref={searchRef} onChange={(e) => onSearchText(e.target.value)} onKeyDown={onSearchKey} />
        </label>
        <span className="act-subtle" id="act-log-hits">
          {hitsLabel}
        </span>
      </div>
      <div className="act-steps" id="act-steps">
        <Steps {...props} />
      </div>
    </>
  );
}
