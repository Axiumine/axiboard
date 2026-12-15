// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page: its head, the annotations, the search box and the steps, each
// opening on its log (actions-run-view.js: actJobHeadHtml, actStepsHtml,
// actLogHtml), as React with the legacy markup.
import * as React from 'react';
import { PICONS, StateIcon } from './icons';
import { AM, relative } from './format';
import { Annotations, LinkTools } from './RunPage';
import type { OnAct } from './RunPage';
import type { Annotation, JobInfo, RunInfo, StepLog } from './types';

const LOG_LINES_SHOWN = 4000; // of a long log: its end, as GitHub opens a running job's last lines

export function JobHead({ job, run, canWrite, now, onAct }: { job: JobInfo; run: RunInfo | null; canWrite: boolean; now: Date; onAct: OnAct }): React.ReactElement {
  const state = AM.runState(job.status, job.conclusion);
  const active = AM.isActive(job.status);
  const when = job.completedAt || job.startedAt || job.createdAt;
  const took = AM.formatDuration(AM.durationMs(job.startedAt, job.completedAt, now.getTime()));
  const sub = active ? `${state.verb}${took ? ` for ${took}` : ''}` : `${state.verb} ${relative(when, now)}${took ? ` in ${took}` : ''}`;
  const rerun = canWrite && !active && run && !AM.isActive(run.status);
  return (
    <>
      <div className="act-page-head">
        <div className="act-page-title">
          <button type="button" className="act-back act-back--inline" data-act="back" title="Back" aria-label="Back" onClick={onAct}>{PICONS.back(12)}</button>
          <StateIcon state={state} size={18} />
          <div><h2>{job.name}</h2><div className="act-subtle">{sub}</div></div>
        </div>
        <div className="act-page-actions">
          {rerun ? <button type="button" className="ws-btn ws-btn--sm" data-act="rerun-job" data-id={job.id} onClick={onAct}>{PICONS.refresh(11)}<span>Re-run this job</span></button> : null}
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="job-more" title="Log options" aria-label="Log options" onClick={onAct}>{PICONS.gear(13)}</button>
          <LinkTools url={job.url} label={job.name} onAct={onAct} />
        </div>
      </div>
      {job.runnerName ? (
        <div className="act-subtle act-runner">Runner: {job.runnerName}{job.runnerGroup ? ` · ${job.runnerGroup}` : ''}{job.labels.length ? <> · {job.labels.map((l, i) => <React.Fragment key={i}>{i ? ' ' : ''}<span className="act-label">{l}</span></React.Fragment>)}</> : null}</div>
      ) : null}
    </>
  );
}

/** Words of the search, marked in a line (actMark). The mark Enter went to gets is-current from the view, after the paint. */
function Marked({ text, search }: { text: string; search: string }): React.ReactElement {
  if (!search) return <>{text}</>;
  const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    /* v8 ignore next -- a match of a non-empty search always has an index and some text */ if (m.index === undefined || !m[0]) continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<mark key={m.index} className="act-hit">{m[0]}</mark>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

interface LogProps {
  text: string; stepKey: string; open: Set<number>; timestamps: boolean; search: string;
  onAct: OnAct;
}

/** A step's log: numbered lines, GitHub's marks coloured, each ##[group] a line that opens on its lines. Of a very long log, the end. */
export function Log({ text, stepKey, open, timestamps, search, onAct }: LogProps): React.ReactElement {
  const lines = AM.logLines(text);
  const needle = search.toLowerCase();
  const hits = new Set<number | string>();
  if (needle) lines.forEach((line, i) => { if (line.text.toLowerCase().includes(needle)) { hits.add(i); if (line.group !== null) hits.add(`g${line.group}`); } });
  const start = Math.max(0, lines.length - LOG_LINES_SHOWN);
  const out: React.ReactElement[] = [];
  if (start > 0) out.push(<div key="note" className="act-log-note">The first {start.toLocaleString('en-US')} lines are left out. Download the log for all of it.</div>);
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (line.group !== null && !open.has(line.group) && !hits.has(`g${line.group}`)) continue;
    const kind = line.kind === 'plain' ? '' : ` act-log--${line.kind}`;
    const num = <span className="act-log-num">{i + 1}</span>;
    const time = timestamps ? <span className="act-log-time" title={line.time || ''}>{AM.logTime(line.time)}</span> : null;
    const body = <Marked text={line.text} search={needle ? search : ''} />;
    if (line.kind === 'group') {
      const isOpen = open.has(i) || hits.has(`g${i}`);
      out.push(<div key={i} className={`act-log-line act-log--group${isOpen ? ' is-open' : ''}`} data-act="log-group" data-step-key={stepKey} data-line={i} onClick={onAct}>{num}{time}<span className="act-log-text">{isOpen ? '▾' : '▸'} {body}</span></div>);
    } else {
      out.push(<div key={i} className={`act-log-line${kind}${line.group !== null ? ' act-log--in-group' : ''}${hits.has(i) ? ' is-hit' : ''}`}>{num}{time}<span className="act-log-text">{body}</span></div>);
    }
  }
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

const Loading = ({ text }: { text: string }) => <div className="git-loading act-loading"><span className="git-loading-dot" />{text}</div>;

export function Steps({ job, open, logs, folded, timestamps, search, now, onAct }: StepsProps): React.ReactElement {
  if (!(job.steps || []).length) {
    const state = AM.runState(job.status, job.conclusion);
    const words = state.bucket === 'skipped' ? 'This job was skipped: it ran no steps.'
      : AM.isActive(job.status) ? 'This job has not started its steps yet.' : 'This job has no steps.';
    return <div className="act-step-live">{words}</div>;
  }
  return (
    <>
      {job.steps.map((step) => {
        const state = AM.runState(step.status, step.conclusion);
        const isOpen = open.has(step.number);
        const took = AM.formatDuration(AM.durationMs(step.startedAt, step.completedAt, now.getTime()));
        const key = `${job.id}/${step.number}`;
        let log: React.ReactNode = null;
        if (isOpen) {
          const entry = logs.get(key);
          if (step.status !== 'completed') {
            log = (
              <div className="act-step-live"><StateIcon state={state} size={12} /><span>{state.bucket === 'running' ? 'This step is running. GitHub gives its log once it has finished.' : 'This step has not started yet.'}</span>
                {state.bucket === 'running' && job.url ? <button type="button" className="ws-btn ws-btn--sm" data-act="link-view" data-url={job.url} data-title={job.name} onClick={onAct}>Follow live on GitHub</button> : null}</div>
            );
          } else if (!entry || 'loading' in entry) {
            log = <Loading text="Reading the log…" />;
          } else if ('error' in entry) {
            const words = entry.pending ? AM.missingStepLog(AM.isActive(job.status)) : entry.error;
            log = <div className="act-step-live">{words} <button type="button" className="act-link" data-act="step-log-retry" data-step={step.number} onClick={onAct}>Try again</button></div>;
          } else {
            log = (
              <div className="act-log" data-step-log={key}>
                {entry.truncated ? <div className="act-log-note">Only the end of the log is shown.</div> : null}
                <Log text={entry.text} stepKey={key} open={folded.get(key) || new Set()} timestamps={timestamps} search={search} onAct={onAct} />
              </div>
            );
          }
        }
        return (
          <div key={step.number} className={`act-step${isOpen ? ' is-open' : ''}`}>
            <button type="button" className="act-step-row" data-act="step-toggle" data-step={step.number} aria-expanded={isOpen} onClick={onAct}>
              <span className="act-step-chevron">{PICONS.chevronRight(10)}</span><StateIcon state={state} size={13} /><span className="act-step-name">{step.name}</span><span className="act-step-time">{took}</span>
            </button>
            {log}
          </div>
        );
      })}
    </>
  );
}

export interface JobPageProps extends StepsProps {
  run: RunInfo | null;
  canWrite: boolean;
  jobAnnotations: Annotation[];
  searchRef: React.RefObject<HTMLInputElement | null>;
  onSearchText(text: string): void;
  onSearchKey(event: React.KeyboardEvent<HTMLInputElement>): void;
  hitsLabel: string;
}

/** The job page: head, annotations, the log tools and the steps. */
export function JobPage(props: JobPageProps): React.ReactElement {
  const { job, run, canWrite, jobAnnotations, searchRef, onSearchText, onSearchKey, hitsLabel, now, onAct } = props;
  // The box is as typed (legacy: the input is made once per page, its attribute stays what it was then).
  const initialSearch = React.useMemo(() => props.search, [job.id]);
  return (
    <>
      <JobHead job={job} run={run} canWrite={canWrite} now={now} onAct={onAct} />
      <Annotations byJob={{ [job.id]: jobAnnotations || [] }} jobs={[job]} sha={job.sha} onAct={onAct} />
      <div className="act-log-tools">
        <label className="pr-search act-search">{PICONS.search(12)}<input key={job.id} type="search" id="act-log-search" placeholder="Search logs" autoComplete="off" spellCheck={false} aria-label="Search the logs of the steps shown" defaultValue={initialSearch} ref={searchRef} onChange={e => onSearchText(e.target.value)} onKeyDown={onSearchKey} /></label>
        <span className="act-subtle" id="act-log-hits">{hitsLabel}</span>
      </div>
      <div className="act-steps" id="act-steps"><Steps {...props} /></div>
    </>
  );
}
