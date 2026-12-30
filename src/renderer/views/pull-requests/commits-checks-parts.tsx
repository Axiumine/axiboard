// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the Commits and Checks tabs of a pull request are made of
// (commits-checks.tsx, checks-tab.tsx): icons, avatars, times, check dots and
// icons, a job's log, the reading and the failed states.
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { CHECK_DOT_TITLES, checkDotKind, checkWord, checkIconName, relative, type Icons, type MaybeText } from './commits-checks-helpers';

export const isWebUrl = (url: string | null | undefined): boolean => /^https?:\/\//i.test(url || '');

/** An icon's SVG markup in a span (the legacy puts PICONS strings inside a wrapper). */
export function IconSpan({ className, icons, name, size, title }: Readonly<{ className: string; icons: Icons; name: string; size: number; title?: string }>): ReactElement {
  const svg = icons[name]?.(size) ?? '';
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS), asked by a name from a fixed list
  return <span className={className} title={title} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** The avatar of a login: GitHub's picture at twice the size, else the first letter (prdAvatarHtml). */
export function Avatar({ login, url, size = 20 }: Readonly<{ login: MaybeText; url: MaybeText; size?: number }>): ReactElement {
  const safe = typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
  if (safe) {
    const sized = `${safe}${safe.includes('?') ? '&' : '?'}s=${size * 2}`;
    return <img className="pr-avatar" src={sized} width={size} height={size} alt="" loading="lazy" referrerPolicy="no-referrer" />;
  }
  return (
    <span className="pr-avatar pr-avatar--none" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      {(login || '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

/** "3 days ago" with its date as the title; nothing for no or a bad date (prdWhen). */
export function When({ iso, now }: Readonly<{ iso: MaybeText; now?: Date | undefined }>): ReactElement | null {
  const text = relative(iso, now);
  // `text` is empty for a missing or a bad date, so a date that has text is a string.
  return text && iso ? (
    <span className="pr-when" title={iso}>
      {text}
    </span>
  ) : null;
}

/** The coloured dot of a checks state; nothing for a state without one (prdCheckDot). */
export function CheckDot({ state }: Readonly<{ state: MaybeText }>): ReactElement | null {
  const kind = checkDotKind(state);
  if (!kind) return null;
  const title = CHECK_DOT_TITLES[kind];
  return <span className={`pr-dot pr-dot--${kind}`} title={title} aria-label={title} />;
}

/** The icon of a check's bucket (prdCheckIcon). */
export function CheckIcon({ bucket, icons }: Readonly<{ bucket: string; icons: Icons }>): ReactElement {
  return <IconSpan className={`pr-check-icon pr-check-icon--${bucket}`} icons={icons} name={checkIconName(bucket)} size={12} title={checkWord(bucket)} />;
}

/** The class of each of GitHub Actions' marks in a log; a debug line has none. */
const LOG_MARKS = new Map<string | undefined, string>([
  ['error', 'pr-log-error'],
  ['warning', 'pr-log-warning'],
  ['notice', 'pr-log-command'],
  ['command', 'pr-log-command'],
  ['debug', ''],
]);

/** One line of a job's log, its mark read. */
function logLine(line: string, key: number): ReactElement {
  const group = /^##\[group](.*)$/.exec(line);
  if (group) {
    return (
      <span key={key} className="pr-log-group">
        ▸ {group[1]}
      </span>
    );
  }
  const mark = /^##\[(error|warning|notice|command|debug)](.*)$/.exec(line);
  if (!mark) return <Fragment key={key}>{line}</Fragment>;
  const cls = LOG_MARKS.get(mark[1]);
  return cls ? (
    <span key={key} className={cls}>
      {mark[2]}
    </span>
  ) : (
    <Fragment key={key}>{mark[2]}</Fragment>
  );
}

/** A job's log, its lines made of GitHub Actions' marks read (prdLogHtml). */
export function LogText({ text }: Readonly<{ text: MaybeText }>): ReactElement {
  const lines = (text || '').split('\n').filter((line) => !line.startsWith('##[endgroup]'));
  const nodes: ReactNode[] = lines.map((line, i) => logLine(line, i));
  // The lines are joined by newlines, as the legacy string is.
  const joined: ReactNode[] = [];
  nodes.forEach((node, i) => {
    if (i) joined.push('\n');
    joined.push(node);
  });
  return <>{joined}</>;
}

export function Loading({ what }: Readonly<{ what: string }>): ReactElement {
  return (
    <div className="pr-files-empty">
      <span className="git-loading-dot"></span>
      {`Reading the ${what}…`}
    </div>
  );
}

export function LoadError({ error, onRetry }: Readonly<{ error: string; onRetry: (() => void) | undefined }>): ReactElement {
  return (
    <div className="pr-files-empty is-error">
      <span>{error}</span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="tab-retry" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
