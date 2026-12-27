// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits and Checks tabs of an open pull request, and the small pieces
// they are made of (pull-request-detail-view.js: prdCommitsHtml, prdChecksHtml,
// prdCheckIcon, prdCheckDot, prdLogHtml, prdWhen, prdAvatarHtml). The same
// markup as the legacy builders: tags, classes, attributes, text, order. With
// a `live` (the view's handlers) they answer clicks; without, they are markup.
import { elementOf } from '../../ui/event-target';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { Fresh } from './paint-stamp';
import {
  CHECK_DOT_TITLES, checkDotKind, checkWord, checkIconName, checksSummaryText, day, duration, relative,
  type Check, type ChecksEntry, type Commit, type CommitsEntry, type Icons, type JobLog, type MaybeText,
} from './commits-checks-helpers';

type Id = string | number;

const isWebUrl = (url: string | null | undefined): boolean => /^https?:\/\//i.test(url || '');

/** What a check's tools act on: its job when its log can be read, its run, its web page. */
const targetsOf = (check: Check, done: boolean): { job: Id | null; runId: Check['runId']; webUrl: string | null } => ({
  job: check.actions && done && check.id ? check.id : null,
  runId: check.runId,
  webUrl: check.url && isWebUrl(check.url) ? check.url : null,
});

/** An icon's SVG markup in a span (the legacy puts PICONS strings inside a wrapper). */
function IconSpan({ className, icons, name, size, title }: { className: string; icons: Icons; name: string; size: number; title?: string }): ReactElement {
  const svg = icons[name]?.(size) ?? '';
  return <span className={className} title={title} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** The avatar of a login: GitHub's picture at twice the size, else the first letter (prdAvatarHtml). */
export function Avatar({ login, url, size = 20 }: { login: MaybeText; url: MaybeText; size?: number }): ReactElement {
  const safe = typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
  if (safe) {
    const sized = `${safe}${safe.includes('?') ? '&' : '?'}s=${size * 2}`;
    return <img className="pr-avatar" src={sized} width={size} height={size} alt="" loading="lazy" referrerPolicy="no-referrer" />;
  }
  return <span className="pr-avatar pr-avatar--none" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">{String(login || '?').slice(0, 1).toUpperCase()}</span>;
}

/** "3 days ago" with its date as the title; nothing for no or a bad date (prdWhen). */
export function When({ iso, now }: { iso?: string | null; now?: Date }): ReactElement | null {
  const text = relative(iso, now);
  // `text` is empty for a missing or a bad date, so a date that has text is a string.
  return text && iso ? <span className="pr-when" title={iso}>{text}</span> : null;
}

/** The coloured dot of a checks state; nothing for a state without one (prdCheckDot). */
export function CheckDot({ state }: { state?: string | null }): ReactElement | null {
  const kind = checkDotKind(state);
  if (!kind) return null;
  const title = CHECK_DOT_TITLES[kind];
  return <span className={`pr-dot pr-dot--${kind}`} title={title} aria-label={title} />;
}

/** The icon of a check's bucket (prdCheckIcon). */
export function CheckIcon({ bucket, icons }: { bucket: string; icons: Icons }): ReactElement {
  return <IconSpan className={`pr-check-icon pr-check-icon--${bucket}`} icons={icons} name={checkIconName(bucket)} size={12} title={checkWord(bucket)} />;
}

/** A job's log, its lines made of GitHub Actions' marks read (prdLogHtml). */
export function LogText({ text }: { text?: string | null }): ReactElement {
  const marks: Record<string, string> = { error: 'pr-log-error', warning: 'pr-log-warning', notice: 'pr-log-command', command: 'pr-log-command', debug: '' };
  const lines = String(text || '').split('\n').filter(line => !line.startsWith('##[endgroup]'));
  const nodes: ReactNode[] = lines.map((line, i) => {
    const group = /^##\[group](.*)$/.exec(line);
    if (group) return <span key={i} className="pr-log-group">▸ {group[1]}</span>;
    const mark = /^##\[(error|warning|notice|command|debug)](.*)$/.exec(line);
    if (mark) {
      const cls = marks[mark[1] as string];
      return cls ? <span key={i} className={cls}>{mark[2]}</span> : mark[2];
    }
    return line;
  });
  // The lines are joined by newlines, as the legacy string is.
  const joined: ReactNode[] = [];
  nodes.forEach((node, i) => {
    if (i) joined.push('\n');
    joined.push(node);
  });
  return <>{joined}</>;
}

function Loading({ what }: { what: string }): ReactElement {
  return <div className="pr-files-empty"><span className="git-loading-dot"></span>{`Reading the ${what}…`}</div>;
}

function LoadError({ error, onRetry }: { error: string; onRetry?: () => void }): ReactElement {
  return (
    <div className="pr-files-empty is-error">
      <span>{error}</span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="tab-retry" onClick={onRetry}>Retry</button>
    </div>
  );
}

/** The hash button: a click copies it and shows it done for a moment. */
function CopySha(props: { commit: Commit; onCopy?: (commit: Commit) => void }): ReactElement {
  return <Fresh><CopyShaButton {...props} /></Fresh>;
}

function CopyShaButton({ commit, onCopy }: { commit: Commit; onCopy?: (commit: Commit) => void }): ReactElement {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = onCopy ? (e: MouseEvent<HTMLElement>): void => {
    e.stopPropagation();
    onCopy(commit);
    setDone(true);
    timer.current = setTimeout(() => { timer.current = null; setDone(false); }, 1200);
  } : undefined;
  return <button type="button" className={done ? 'pr-sha mono is-done' : 'pr-sha mono'} data-act="copy-sha" title={`Copy the full hash: ${commit.oid}`} onClick={copy}>{commit.short}</button>;
}

/** What the Commits tab does on a click, when it is live. */
export type CommitsLive = {
  retry(): void;
  /** A commit's row was clicked (or Enter or Space pressed on it). */
  toggle(commit: Commit): void;
  copySha(commit: Commit): void;
  web(commit: Commit): void;
  /** The files of an open commit. */
  files(commit: Commit): ReactNode;
};

// --- Commits ---

export type CommitsProps = {
  entry: CommitsEntry | null | undefined;
  /** The ids of the commits shown open. */
  openCommits: ReadonlySet<string>;
  now?: Date;
  icons: Icons;
  live?: CommitsLive;
};

type CommitDay = { day: string; key: string; commits: Commit[] };

/** The commits of each day, in the order of the list. */
function commitDays(list: readonly Commit[]): CommitDay[] {
  const days: CommitDay[] = [];
  for (const commit of list) {
    const label = day(commit.date);
    const last = days[days.length - 1];
    if (!last || last.day !== label) days.push({ day: label, key: label + commit.oid, commits: [commit] });
    else last.commits.push(commit);
  }
  return days;
}

type CommitItemProps = Readonly<{
  commit: Commit;
  open: boolean;
  now: Date;
  icons: Icons;
  live: CommitsLive | undefined;
}>;

/** A commit's line: a click opens it; its hash and its page on GitHub at the end. */
function CommitRow({ commit: c, open, now, icons, live }: CommitItemProps): ReactElement {
  return (
    <div
      className="pr-commit-row"
      data-act="commit-toggle"
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={live ? (e: MouseEvent<HTMLElement>) => { if (elementOf(e.target)?.closest('.pr-commit-tools')) return; live.toggle(c); } : undefined}
      onKeyDown={live ? (e: KeyboardEvent<HTMLElement>) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); live.toggle(c); } } : undefined}
    >
      <IconSpan className="pr-chevron" icons={icons} name="chevronRight" size={10} />
      <Avatar login={c.author} url={c.avatar} size={18} />
      <div className="pr-commit-main">
        <div className="pr-commit-title">{c.headline}<CheckDot state={c.checks} /></div>
        <div className="pr-commit-meta"><b>{c.author}</b> committed <When iso={c.date} now={now} /></div>
      </div>
      <span className="pr-commit-tools">
        <CopySha commit={c} onCopy={live?.copySha} />
        {isWebUrl(c.url) ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="commit-web" title="Open the commit on GitHub" aria-label={`Open ${c.short} on GitHub`} onClick={live ? (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); live.web(c); } : undefined} dangerouslySetInnerHTML={{ __html: icons.globe?.(12) ?? '' }} />
        ) : null}
      </span>
    </div>
  );
}

/** A commit: its line and, when it is open, its message and its files. */
function CommitItem(props: CommitItemProps): ReactElement {
  const { commit: c, open, live } = props;
  return (
    <div className={`pr-commit${open ? ' open' : ''}`} data-commit={c.oid}>
      <CommitRow {...props} />
      {open ? (
        <div className="pr-commit-detail">
          {c.body ? <pre className="pr-commit-body">{c.body}</pre> : null}
          <div className="pr-commit-files" data-commit-files={c.oid}>{live ? live.files(c) : null}</div>
        </div>
      ) : null}
    </div>
  );
}

export function Commits({ entry, openCommits, now = new Date(), icons, live }: CommitsProps): ReactElement {
  if (!entry || (entry.loading && !entry.list)) return <Loading what="commits" />;
  if (entry.error && !entry.list) return <LoadError error={entry.error} onRetry={live?.retry} />;
  const list = entry.list ?? [];
  if (!list.length) return <div className="pr-files-empty">No commits.</div>;
  return (
    <>
      {commitDays(list).map(({ day: label, key, commits }) => (
        <Fragment key={key}>
          <div className="pr-day">{`Commits on ${label}`}</div>
          <div className="pr-commits">
            {commits.map((c) => <CommitItem key={c.oid} commit={c} open={openCommits.has(c.oid)} now={now} icons={icons} live={live} />)}
          </div>
        </Fragment>
      ))}
      {entry.truncated ? <div className="pr-footer">GitHub lists the first 250 commits of a pull request.</div> : null}
    </>
  );
}

// --- Checks ---

export type ChecksProps = {
  entry: ChecksEntry | null | undefined;
  /** The ids of the jobs whose log is open. */
  openLogs: ReadonlySet<Id>;
  /** The logs read so far, by job id. */
  logs: ReadonlyMap<Id, JobLog>;
  /** Whether the Git tab's Actions view can open a run (legacy: openActionsRun is a function). */
  canOpenActions: boolean;
  icons: Icons;
  live?: ChecksLive;
};

/** What the Checks tab does on a click, when it is live. */
export type ChecksLive = {
  retry(): void;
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

/** A button that asks GitHub to run jobs again: disabled meanwhile, back when GitHub refused. */
function RerunButton(props: { act: string; data: Record<string, Id>; params: Record<string, unknown>; live?: ChecksLive; children: ReactNode }): ReactElement {
  return <Fresh><RerunButtonBody {...props} /></Fresh>;
}

function RerunButtonBody({ act, data, params, live, children }: { act: string; data: Record<string, Id>; params: Record<string, unknown>; live?: ChecksLive; children: ReactNode }): ReactElement {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const run = live ? (async (): Promise<void> => {
    setBusy(true);
    const ok = await live.rerun(params);
    if (!ok && mounted.current) setBusy(false);
  }) : undefined;
  const attrs: Record<string, Id> = {};
  for (const [key, value] of Object.entries(data)) attrs[`data-${key}`] = value;
  return <button type="button" className="ws-ghost ws-ghost--sm" data-act={act} {...attrs} disabled={busy ? true : undefined} onClick={run}>{children}</button>;
}

/** The text of a log, kept at its end the first time it is shown. */
function LogPre(props: { id: Id; text?: string | null; live?: ChecksLive }): ReactElement {
  // The log is a new element at every paint (it starts at the top, and is scrolled to its end only the first time it is shown).
  return <Fresh><LogPreText {...props} /></Fresh>;
}

function LogPreText({ id, text, live }: { id: Id; text?: string | null; live?: ChecksLive }): ReactElement {
  const ref = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (live && ref.current) live.scrollLog(id, ref.current);
  });
  return <pre className="pr-log" data-log={id} ref={ref}><LogText text={text} /></pre>;
}

type Group = { name: string; checks: Check[]; runs: Set<Id> };

function JobLogView({ log, id, live }: { log: JobLog | undefined; id: Id; live?: ChecksLive }): ReactElement {
  if (!log || log.loading) return <div className="pr-log-note"><span className="git-loading-dot"></span>Reading the log…</div>;
  if (log.error) return <div className="pr-log-note is-error">{log.error}</div>;
  return (
    <>
      {log.truncated ? <div className="pr-log-note">Only the end of the log is shown.</div> : null}
      <LogPre id={id} text={log.text} live={live} />
    </>
  );
}

export function Checks({ entry, openLogs, logs, canOpenActions, icons, live }: ChecksProps): ReactElement {
  if (!entry || (entry.loading && !entry.list)) return <Loading what="checks" />;
  if (entry.error && !entry.list) return <LoadError error={entry.error} onRetry={live?.retry} />;
  const list = entry.list ?? [];
  if (!list.length) return <div className="pr-files-empty">No checks on the last commit.</div>;
  const groups: Group[] = [];
  for (const check of list) {
    const name = check.group || 'Other checks';
    let group = groups.find(g => g.name === name);
    if (!group) { group = { name, checks: [], runs: new Set() }; groups.push(group); }
    group.checks.push(check);
    if (check.actions && check.runId && check.bucket === 'fail') group.runs.add(check.runId);
  }
  return (
    <>
      <div className="pr-checks-head">{checksSummaryText(entry.summary || {})}</div>
      {groups.map(group => (
        <div key={group.name} className="pr-check-group">
          <div className="pr-check-group-head">
            <span>{group.name}</span>
            {[...group.runs].map(runId => <RerunButton key={runId} act="rerun-failed" data={{ run: runId }} params={{ kind: 'rerun', runId: Number(runId), failedOnly: true }} live={live}>Re-run failed jobs</RerunButton>)}
          </div>
          {group.checks.map((check, index) => {
            const done = check.status === 'COMPLETED';
            const { job, runId, webUrl } = targetsOf(check, done);
            const logOpen = job !== null && openLogs.has(job);
            const secs = duration(check.startedAt, check.completedAt);
            return (
              <div key={`${check.id ?? check.name}-${index}`} className="pr-check" data-check={check.id ?? check.name}>
                <CheckIcon bucket={check.bucket} icons={icons} />
                <span className="pr-check-name">{check.name}</span>
                {check.required ? <span className="pr-flag">Required</span> : null}
                <span className="pr-check-title">{check.title || (check.event ? `on ${check.event}` : '')}</span>
                <span className="pr-check-time">{secs}</span>
                <span className="pr-check-tools">
                  {job !== null ? <button type="button" className="ws-ghost ws-ghost--sm" data-act="check-log" data-job={job} aria-expanded={logOpen} onClick={live ? () => live.log(job) : undefined}>{logOpen ? 'Hide log' : 'Log'}</button> : null}
                  {job !== null ? <RerunButton act="rerun-job" data={{ job }} params={{ kind: 'rerun-job', jobId: Number(check.id) }} live={live}>Re-run</RerunButton> : null}
                  {check.actions && runId && canOpenActions ? <button type="button" className="ws-ghost ws-ghost--sm" data-act="check-actions" data-run={runId} data-job={check.id || ''} title="Open this job in the Git tab's Actions view" onClick={live ? () => live.actions(runId, Number(check.id) || null) : undefined}>Open in Actions</button> : null}
                  {webUrl !== null ? <button type="button" className="ws-ghost ws-ghost--sm" data-act="check-details" data-url={webUrl} onClick={live ? () => live.details(webUrl) : undefined}>Details</button> : null}
                </span>
                {logOpen ? <div className="pr-check-log"><JobLogView log={logs.get(job)} id={job} live={live} /></div> : null}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
