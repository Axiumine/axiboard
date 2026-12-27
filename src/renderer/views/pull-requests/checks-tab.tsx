// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Checks tab of an open pull request (pull-request-detail-view.js:
// prdChecksHtml): the checks by group, with their logs and re-runs. The same
// markup as the legacy builder. With a `live` (the view's handlers) it answers
// clicks; without, it is markup.
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { CheckIcon, LoadError, Loading, LogText, isWebUrl } from './commits-checks-parts';
import { checksSummaryText, duration, type Check, type ChecksEntry, type Icons, type JobLog } from './commits-checks-helpers';
import { Fresh } from './paint-stamp';

type Id = string | number;

/** What a check's tools act on: its job when its log can be read, its run, its web page. */
const targetsOf = (check: Check, done: boolean): { job: Id | null; runId: Check['runId']; webUrl: string | null } => ({
  job: check.actions && done && check.id ? check.id : null,
  runId: check.runId,
  webUrl: check.url && isWebUrl(check.url) ? check.url : null,
});

type ChecksProps = Readonly<{
  entry: ChecksEntry | null | undefined;
  /** The ids of the jobs whose log is open. */
  openLogs: ReadonlySet<Id>;
  /** The logs read so far, by job id. */
  logs: ReadonlyMap<Id, JobLog>;
  /** Whether the Git tab's Actions view can open a run (legacy: openActionsRun is a function). */
  canOpenActions: boolean;
  icons: Icons;
  live?: ChecksLive;
}>;

/** What the Checks tab does on a click, when it is live. */
export type ChecksLive = {
  retry: () => void;
  /** Details: the check's page on GitHub. */
  details(url: string): void;
  /** Open in Actions. */
  actions(runId: Id, jobId: Id | null): void;
  /** Log, or Hide log. */
  log(jobId: Id): void;
  /** Re-run, or Re-run failed jobs: the answer is true once GitHub took it (the button then stays disabled). */
  rerun(params: Record<string, unknown>): Promise<boolean>;
  /** A log that has not been scrolled to its end yet (the end is where a failure says why). */
  scrollLog(jobId: Id, pre: HTMLElement): void;
};

type RerunProps = Readonly<{ act: string; data: Record<string, Id>; params: Record<string, unknown>; live: ChecksLive | undefined; children: ReactNode }>;

/** A button that asks GitHub to run jobs again: disabled meanwhile, back when GitHub refused. */
function RerunButton(props: RerunProps): ReactElement {
  return (
    <Fresh>
      <RerunButtonBody {...props} />
    </Fresh>
  );
}

function RerunButtonBody({ act, data, params, live, children }: RerunProps): ReactElement {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = live
    ? async (): Promise<void> => {
        setBusy(true);
        const ok = await live.rerun(params);
        if (!ok && mounted.current) setBusy(false);
      }
    : undefined;
  const attrs: Record<string, Id> = {};
  for (const [key, value] of Object.entries(data)) attrs[`data-${key}`] = value;
  return (
    <button type="button" className="ws-ghost ws-ghost--sm" data-act={act} {...attrs} disabled={busy ? true : undefined} onClick={run ? () => void run() : undefined}>
      {children}
    </button>
  );
}

type LogPreProps = Readonly<{ id: Id; text: string | undefined; live: ChecksLive | undefined }>;

/** The text of a log, kept at its end the first time it is shown. */
function LogPre(props: LogPreProps): ReactElement {
  // The log is a new element at every paint (it starts at the top, and is scrolled to its end only the first time it is shown).
  return (
    <Fresh>
      <LogPreText {...props} />
    </Fresh>
  );
}

function LogPreText({ id, text, live }: LogPreProps): ReactElement {
  const ref = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (live && ref.current) live.scrollLog(id, ref.current);
  });
  return (
    <pre className="pr-log" data-log={id} ref={ref}>
      <LogText text={text} />
    </pre>
  );
}

function JobLogView({ log, id, live }: Readonly<{ log: JobLog | undefined; id: Id; live: ChecksLive | undefined }>): ReactElement {
  if (!log || log.loading) {
    return (
      <div className="pr-log-note">
        <span className="git-loading-dot"></span>Reading the log…
      </div>
    );
  }
  if (log.error) return <div className="pr-log-note is-error">{log.error}</div>;
  return (
    <>
      {log.truncated ? <div className="pr-log-note">Only the end of the log is shown.</div> : null}
      <LogPre id={id} text={log.text} live={live} />
    </>
  );
}

/** A job's Log (or Hide log) and Re-run buttons. */
function JobTools({ check, job, logOpen, live }: Readonly<{ check: Check; job: Id; logOpen: boolean; live: ChecksLive | undefined }>): ReactElement {
  return (
    <>
      <button type="button" className="ws-ghost ws-ghost--sm" data-act="check-log" data-job={job} aria-expanded={logOpen} onClick={live ? () => live.log(job) : undefined}>
        {logOpen ? 'Hide log' : 'Log'}
      </button>
      <RerunButton act="rerun-job" data={{ job }} params={{ kind: 'rerun-job', jobId: Number(check.id) }} live={live}>
        Re-run
      </RerunButton>
    </>
  );
}

type CheckLinksProps = Readonly<{ check: Check; runId: Check['runId']; webUrl: string | null; canOpenActions: boolean; live: ChecksLive | undefined }>;

/** Open in Actions and Details: where a check can be read. */
function CheckLinks({ check, runId, webUrl, canOpenActions, live }: CheckLinksProps): ReactElement {
  return (
    <>
      {check.actions && runId && canOpenActions ? (
        <button type="button" className="ws-ghost ws-ghost--sm" data-act="check-actions" data-run={runId} data-job={check.id || ''} title="Open this job in the Git tab's Actions view" onClick={live ? () => live.actions(runId, Number(check.id) || null) : undefined}>
          Open in Actions
        </button>
      ) : null}
      {webUrl !== null ? (
        <button type="button" className="ws-ghost ws-ghost--sm" data-act="check-details" data-url={webUrl} onClick={live ? () => live.details(webUrl) : undefined}>
          Details
        </button>
      ) : null}
    </>
  );
}

type CheckRowProps = Readonly<{
  check: Check;
  icons: Icons;
  openLogs: ReadonlySet<Id>;
  logs: ReadonlyMap<Id, JobLog>;
  canOpenActions: boolean;
  live: ChecksLive | undefined;
}>;

/** A check's line: its bucket, name, title, time and tools, and its log when it is open. */
function CheckRow({ check, icons, openLogs, logs, canOpenActions, live }: CheckRowProps): ReactElement {
  const done = check.status === 'COMPLETED';
  const { job, runId, webUrl } = targetsOf(check, done);
  const logOpen = job !== null && openLogs.has(job);
  const secs = duration(check.startedAt, check.completedAt);
  return (
    <div className="pr-check" data-check={check.id ?? check.name}>
      <CheckIcon bucket={check.bucket} icons={icons} />
      <span className="pr-check-name">{check.name}</span>
      {check.required ? <span className="pr-flag">Required</span> : null}
      <span className="pr-check-title">{check.title || (check.event ? `on ${check.event}` : '')}</span>
      <span className="pr-check-time">{secs}</span>
      <span className="pr-check-tools">
        {job !== null ? <JobTools check={check} job={job} logOpen={logOpen} live={live} /> : null}
        <CheckLinks check={check} runId={runId} webUrl={webUrl} canOpenActions={canOpenActions} live={live} />
      </span>
      {logOpen ? (
        <div className="pr-check-log">
          <JobLogView log={logs.get(job)} id={job} live={live} />
        </div>
      ) : null}
    </div>
  );
}

type Group = { name: string; checks: Check[]; runs: Set<Id> };

/** The checks by their group, in the order of the list, each group with its failed runs. */
function checkGroups(list: readonly Check[]): Group[] {
  const groups: Group[] = [];
  for (const check of list) {
    const name = check.group || 'Other checks';
    let group = groups.find((g) => g.name === name);
    if (!group) {
      group = { name, checks: [], runs: new Set() };
      groups.push(group);
    }
    group.checks.push(check);
    if (check.actions && check.runId && check.bucket === 'fail') group.runs.add(check.runId);
  }
  return groups;
}

export function Checks({ entry, openLogs, logs, canOpenActions, icons, live }: ChecksProps): ReactElement {
  if (!entry || (entry.loading && !entry.list)) return <Loading what="checks" />;
  if (entry.error && !entry.list) return <LoadError error={entry.error} onRetry={live?.retry} />;
  const list = entry.list ?? [];
  if (!list.length) return <div className="pr-files-empty">No checks on the last commit.</div>;
  return (
    <>
      <div className="pr-checks-head">{checksSummaryText(entry.summary || {})}</div>
      {checkGroups(list).map((group) => (
        <div key={group.name} className="pr-check-group">
          <div className="pr-check-group-head">
            <span>{group.name}</span>
            {[...group.runs].map((runId) => (
              <RerunButton key={runId} act="rerun-failed" data={{ run: runId }} params={{ kind: 'rerun', runId: Number(runId), failedOnly: true }} live={live}>
                Re-run failed jobs
              </RerunButton>
            ))}
          </div>
          {group.checks.map((check, index) => (
            <CheckRow key={`${check.id ?? check.name}-${index}`} check={check} icons={icons} openLogs={openLogs} logs={logs} canOpenActions={canOpenActions} live={live} />
          ))}
        </div>
      ))}
    </>
  );
}
