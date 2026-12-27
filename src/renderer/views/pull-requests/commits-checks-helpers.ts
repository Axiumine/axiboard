// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small pieces the Pull Requests detail view draws with (pull-request-detail-view.js:
// prdWhen, prdDuration, prdLabelStyle, prdChecksSummaryText, prdLogHtml, the day
// heading of the commits) as typed functions with the same outputs.
import { pageHas } from './page-has';

/** One of the app's PICONS: the SVG markup for a size. */
/** A text GitHub may not give: a prop of this type takes what an answer lacks as it is. */
export type MaybeText = string | null | undefined;

export type IconFn = (size: number) => string;
export type Icons = Readonly<Record<string, IconFn | undefined>>;

export type Check = {
  kind?: string;
  id?: number | string | null;
  name: string;
  title?: string | null;
  group?: string | null;
  runId?: number | string | null;
  event?: string | null;
  status?: string | null;
  conclusion?: string | null;
  bucket: string;
  startedAt?: string | null;
  completedAt?: string | null;
  url?: string | null;
  required?: boolean;
  actions?: boolean;
};

export type ChecksSummary = { pass?: number; fail?: number; pending?: number; skipped?: number; cancelled?: number };

export type ChecksEntry = {
  loading?: boolean;
  error?: string | null;
  list?: Check[];
  summary?: ChecksSummary;
};

export type JobLog = { loading?: boolean; error?: string | null; truncated?: boolean; text?: string };

export type Commit = {
  oid: string;
  short: string;
  headline: string;
  body?: string | null;
  date?: string | null;
  author: string;
  avatar?: string | null;
  url?: string | null;
  checks?: string | null;
};

export type CommitsEntry = {
  loading?: boolean;
  error?: string | null;
  list?: Commit[];
  truncated?: boolean;
  totalCount?: number;
};

/** utils.js escapeHtml: what a text node's innerHTML gives (quotes are left alone). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/ /g, '&nbsp;');
}

/** project-pull-requests-view.js prAttr: escapeHtml with the quotes escaped too. */
export function attr(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** git-graph-render.js gitGraphFormatRelative. */
export function formatRelative(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const suffix = diffMs >= 0 ? 'ago' : 'from now';
  if (abs < 45000) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ${suffix}`;
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ${suffix}`;
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ${suffix}`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ${suffix}`;
  const years = Math.round(days / 365);
  return `${years} year${years === 1 ? '' : 's'} ${suffix}`;
}

/**
 * project-pull-requests-view.js prRelative ("" for no or a bad date): the
 * Git Graph's relative time (formatRelative, its twin here), or the day when
 * the page has no Git Graph's (pageHas.relativeTimes, false only in tests).
 */
export function relative(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (pageHas.relativeTimes) return formatRelative(date, now);
  return date.toISOString().slice(0, 10);
}

/** "3m 12s", "45s", "1h 2m": how long a check ran (prdDuration). */
export function duration(start: string | null | undefined, end: string | null | undefined): string {
  const a = Date.parse(start || '');
  const b = Date.parse(end || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '';
  const s = Math.round((b - a) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** The custom properties of a label's colours on the dark page (prdLabelStyle), in order. */
export function labelStyleVars(color: string | null | undefined): [string, string][] {
  const hex = color && /^[0-9a-f]{6}$/i.test(color) ? color : '8a8aa0';
  const channel = (at: number): number => parseInt(hex.slice(at, at + 2), 16);
  const r = channel(0),
    g = channel(2),
    b = channel(4);
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const mix = light < 0.55 ? 0.5 : 0.1;
  const text = [r, g, b].map((v) => Math.round(v + (255 - v) * mix));
  return [
    ['--label-bg', `rgba(${r},${g},${b},0.18)`],
    ['--label-border', `rgba(${r},${g},${b},0.45)`],
    ['--label-text', `rgb(${text.join(',')})`],
  ];
}

/** A label's colours as a style object, for React. */
export function labelStyleObject(color: string | null | undefined): Record<string, string> {
  return Object.fromEntries(labelStyleVars(color));
}

/** A label's colours as the style attribute's text (prdLabelStyle). */
export function labelStyle(color: string | null | undefined): string {
  return labelStyleVars(color)
    .map(([name, value]) => `${name}:${value}`)
    .join(';');
}

/** The checks' roll-up line: "1 failing, 2 in progress, 3 successful" (prdChecksSummaryText). */
export function checksSummaryText(summary: ChecksSummary): string {
  const parts: string[] = [];
  if (summary.fail) parts.push(`${summary.fail} failing`);
  if (summary.pending) parts.push(`${summary.pending} in progress`);
  if (summary.cancelled) parts.push(`${summary.cancelled} cancelled`);
  if (summary.skipped) parts.push(`${summary.skipped} skipped`);
  if (summary.pass) parts.push(`${summary.pass} successful`);
  return parts.join(', ');
}

export const CHECK_WORDS: Readonly<Record<string, string>> = { pass: 'Successful', fail: 'Failing', pending: 'In progress', skipped: 'Skipped', cancelled: 'Cancelled' };

/** The word a bucket has as a tooltip ("" for one it does not know). */
export function checkWord(bucket: string): string {
  return (Object.hasOwn(CHECK_WORDS, bucket) ? CHECK_WORDS[bucket] : undefined) ?? '';
}

const CHECK_ICON_NAMES: Readonly<Record<string, string>> = { pass: 'check', fail: 'x', pending: 'clock', skipped: 'chevronRight', cancelled: 'x' };

/** The name of the icon a check's bucket shows (prdCheckIcon). */
export function checkIconName(bucket: string): string {
  return (Object.hasOwn(CHECK_ICON_NAMES, bucket) ? CHECK_ICON_NAMES[bucket] : undefined) ?? 'clock';
}

/** 'ok' | 'fail' | 'wait', or null when a state has no dot (prdCheckDot). */
export function checkDotKind(state: string | null | undefined): 'ok' | 'fail' | 'wait' | null {
  if (state === 'SUCCESS') return 'ok';
  if (state === 'FAILURE' || state === 'ERROR') return 'fail';
  if (state === 'PENDING' || state === 'EXPECTED') return 'wait';
  return null;
}

export const CHECK_DOT_TITLES: Readonly<Record<'ok' | 'fail' | 'wait', string>> = { ok: 'Checks passed', fail: 'Checks failed', wait: 'Checks running' };

/** The heading of a day of commits (prdDay). */
export function day(iso: string | null | undefined): string {
  const date = new Date(iso || '');
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * A job's log with GitHub Actions' own markers read, as HTML (prdLogHtml): a
 * group's title stands out (its end mark goes), errors in red, warnings in
 * yellow, commands in blue.
 */
export function logHtml(text: string | null | undefined): string {
  const marks: Record<string, string> = { error: 'pr-log-error', warning: 'pr-log-warning', notice: 'pr-log-command', command: 'pr-log-command', debug: '' };
  return String(text || '')
    .split('\n')
    .filter((line) => !line.startsWith('##[endgroup]'))
    .map((line) => {
      const group = /^##\[group](.*)$/.exec(line);
      if (group) return `<span class="pr-log-group">▸ ${escapeHtml(group[1])}</span>`;
      const mark = /^##\[(error|warning|notice|command|debug)](.*)$/.exec(line);
      if (mark) {
        const cls = marks[mark[1] as string];
        return cls ? `<span class="${cls}">${escapeHtml(mark[2])}</span>` : escapeHtml(mark[2]);
      }
      return escapeHtml(line);
    })
    .join('\n');
}
