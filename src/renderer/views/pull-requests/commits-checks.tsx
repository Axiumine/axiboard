// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits and Checks tabs of an open pull request (pull-request-detail-view.js:
// prdCommitsHtml, prdChecksHtml). The same markup as the legacy builders: tags,
// classes, attributes, text, order. With a `live` (the view's handlers) they
// answer clicks; without, they are markup. The pieces both are made of are in
// commits-checks-parts.tsx, the Checks tab in checks-tab.tsx.
import { elementOf } from '../../ui/event-target';
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { Fresh } from './paint-stamp';
import { Avatar, CheckDot, CheckIcon, IconSpan, LoadError, Loading, LogText, When, isWebUrl } from './commits-checks-parts';
import { day, type Commit, type CommitsEntry, type Icons } from './commits-checks-helpers';

export { Avatar, CheckDot, CheckIcon, LogText, When };
export { Checks } from './checks-tab';
export type { ChecksLive } from './checks-tab';

type CopyShaProps = Readonly<{ commit: Commit; onCopy: ((commit: Commit) => void) | undefined }>;

/** The hash button: a click copies it and shows it done for a moment. */
function CopySha(props: CopyShaProps): ReactElement {
  return (
    <Fresh>
      <CopyShaButton {...props} />
    </Fresh>
  );
}

function CopyShaButton({ commit, onCopy }: CopyShaProps): ReactElement {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = onCopy
    ? (e: MouseEvent<HTMLElement>): void => {
        e.stopPropagation();
        onCopy(commit);
        setDone(true);
        timer.current = setTimeout(() => {
          timer.current = null;
          setDone(false);
        }, 1200);
      }
    : undefined;
  return (
    <button type="button" className={done ? 'pr-sha mono is-done' : 'pr-sha mono'} data-act="copy-sha" title={`Copy the full hash: ${commit.oid}`} onClick={copy}>
      {commit.short}
    </button>
  );
}

/** What the Commits tab does on a click, when it is live. */
export type CommitsLive = {
  retry: () => void;
  /** A commit's row was clicked (or Enter or Space pressed on it). */
  toggle(commit: Commit): void;
  copySha: (commit: Commit) => void;
  web(commit: Commit): void;
  /** The files of an open commit. */
  files(commit: Commit): ReactNode;
};

// --- Commits ---

export type CommitsProps = Readonly<{
  entry: CommitsEntry | null | undefined;
  /** The ids of the commits shown open. */
  openCommits: ReadonlySet<string>;
  now?: Date;
  icons: Icons;
  live?: CommitsLive;
}>;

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

/** The hash, and the commit's page on GitHub, at the end of its line. */
function CommitTools({ commit: c, icons, live }: Readonly<{ commit: Commit; icons: Icons; live: CommitsLive | undefined }>): ReactElement {
  return (
    <span className="pr-commit-tools">
      <CopySha commit={c} onCopy={live?.copySha} />
      {isWebUrl(c.url) ? (
        <button
          type="button"
          className="ws-btn ws-btn--sm ws-btn--icon"
          data-act="commit-web"
          title="Open the commit on GitHub"
          aria-label={`Open ${c.short} on GitHub`}
          onClick={
            live
              ? (e: MouseEvent<HTMLElement>) => {
                  e.stopPropagation();
                  live.web(c);
                }
              : undefined
          }
          // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS.globe)
          dangerouslySetInnerHTML={{ __html: icons.globe?.(12) ?? '' }}
        />
      ) : null}
    </span>
  );
}

/** A commit's line: a click opens it; its hash and its page on GitHub at the end. */
function CommitRow({ commit: c, open, now, icons, live }: CommitItemProps): ReactElement {
  return (
    <div
      className="pr-commit-row"
      data-act="commit-toggle"
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={
        live
          ? (e: MouseEvent<HTMLElement>) => {
              if (elementOf(e.target)?.closest('.pr-commit-tools')) return;
              live.toggle(c);
            }
          : undefined
      }
      onKeyDown={
        live
          ? (e: KeyboardEvent<HTMLElement>) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                live.toggle(c);
              }
            }
          : undefined
      }
    >
      <IconSpan className="pr-chevron" icons={icons} name="chevronRight" size={10} />
      <Avatar login={c.author} url={c.avatar} size={18} />
      <div className="pr-commit-main">
        <div className="pr-commit-title">
          {c.headline}
          <CheckDot state={c.checks} />
        </div>
        <div className="pr-commit-meta">
          <b>{c.author}</b> committed <When iso={c.date} now={now} />
        </div>
      </div>
      <CommitTools commit={c} icons={icons} live={live} />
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
          <div className="pr-commit-files" data-commit-files={c.oid}>
            {live ? live.files(c) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The line under the list when GitHub cut it short. */
function TruncatedNote({ truncated }: Readonly<{ truncated: boolean | undefined }>): ReactElement | null {
  return truncated ? <div className="pr-footer">GitHub lists the first 250 commits of a pull request.</div> : null;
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
            {commits.map((c) => (
              <CommitItem key={c.oid} commit={c} open={openCommits.has(c.oid)} now={now} icons={icons} live={live} />
            ))}
          </div>
        </Fragment>
      ))}
      <TruncatedNote truncated={entry.truncated} />
    </>
  );
}
