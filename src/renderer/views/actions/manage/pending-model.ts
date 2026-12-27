// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pending jobs page's data: the reasons a job waits (as Axirunners words
// them), the table's columns and which of them the user keeps, and how long a
// job has waited. No React here.

/** A reason main gives (actions-pending.ts) and how the page says it. `stuck`: the job will not start by itself. */
export interface ReasonInfo {
  text: string;
  bucket: string;
  hint: string;
  stuck: boolean;
}

export const REASONS: Readonly<Record<string, ReasonInfo | undefined>> = {
  runners_busy: { text: 'Runners busy', bucket: 'running', hint: 'Runners with its labels are online, all occupied.', stuck: false },
  runners_offline: { text: 'Runners offline', bucket: 'failure', hint: 'Runners with its labels exist, none is online.', stuck: true },
  no_runner: { text: 'No runner matches', bucket: 'failure', hint: 'No runner this repository may use has all its labels. It will not start by itself.', stuck: true },
  idle_runner_available: { text: 'Idle runner available', bucket: 'action', hint: 'A matching runner is free. Normal for a moment; suspicious if it lasts.', stuck: false },
  waiting_approval: { text: 'Waiting for approval', bucket: 'waiting', hint: "An environment or a fork's pull request needs someone to approve it.", stuck: false },
  concurrency: { text: 'Concurrency limit', bucket: 'queued', hint: 'Another run of the same concurrency group goes first.', stuck: false },
  github_hosted: { text: 'GitHub-hosted queue', bucket: 'queued', hint: "Waiting for one of GitHub's machines.", stuck: false },
  no_jobs: { text: 'No jobs yet', bucket: 'neutral', hint: 'The run is queued and GitHub has created no job for it.', stuck: false },
  unknown: { text: 'Runners not readable', bucket: 'neutral', hint: 'The account may not read every runner this repository can use, so it cannot tell.', stuck: false },
};

const UNKNOWN_REASON: ReasonInfo = { text: '', bucket: 'neutral', hint: '', stuck: false };

/** The words for a reason; the key itself for one this version does not know. */
export function reasonInfo(reason: string): ReasonInfo {
  return REASONS[reason] || { ...UNKNOWN_REASON, text: reason };
}

export type ColumnKey = 'waiting' | 'reason' | 'state' | 'workflow' | 'job' | 'title' | 'branch' | 'event' | 'actor' | 'labels' | 'repository' | 'owner' | 'link';

export interface ColumnDef {
  key: ColumnKey;
  label: string;
  /** Its track in the table's grid. */
  width: string;
  /** Shown until the user chooses. */
  shown: boolean;
}

/** The table's columns, in the order they are drawn; the first eleven are Axirunners' pending table (plus State and Title). */
export const COLUMNS: readonly ColumnDef[] = [
  { key: 'waiting', label: 'Waiting', width: '84px', shown: true },
  { key: 'reason', label: 'Why', width: 'minmax(130px, 1.1fr)', shown: true },
  { key: 'state', label: 'State', width: '80px', shown: false },
  { key: 'workflow', label: 'Workflow', width: 'minmax(0, 1fr)', shown: true },
  { key: 'job', label: 'Job', width: 'minmax(0, 1.2fr)', shown: true },
  { key: 'title', label: 'Title', width: 'minmax(0, 1.4fr)', shown: false },
  { key: 'branch', label: 'Branch', width: 'minmax(0, 1fr)', shown: true },
  { key: 'event', label: 'Event', width: '90px', shown: true },
  { key: 'actor', label: 'By', width: 'minmax(60px, 0.7fr)', shown: true },
  { key: 'labels', label: 'Needs labels', width: 'minmax(0, 1.6fr)', shown: true },
  { key: 'repository', label: 'Repository', width: 'minmax(0, 1fr)', shown: false },
  { key: 'owner', label: 'Owner', width: 'minmax(60px, 0.7fr)', shown: false },
  { key: 'link', label: 'Link', width: '64px', shown: true },
];

const KEYS = new Set<string>(COLUMNS.map((c) => c.key));

export const DEFAULT_COLUMNS: readonly ColumnKey[] = COLUMNS.filter((c) => c.shown).map((c) => c.key);

/** The keys that are columns, in the table's order, once each: what a stored or given list comes to. */
export function cleanColumns(keys: readonly unknown[]): ColumnKey[] {
  const wanted = new Set(keys.filter((k): k is string => typeof k === 'string' && KEYS.has(k)));
  return COLUMNS.filter((c) => wanted.has(c.key)).map((c) => c.key);
}

/** The columns with `key` shown or hidden. The last one shown stays: a table with no column is no table. */
export function toggleColumn(columns: readonly ColumnKey[], key: ColumnKey): ColumnKey[] {
  if (columns.includes(key)) return columns.length > 1 ? columns.filter((k) => k !== key) : [...columns];
  return cleanColumns([...columns, key]);
}

export const COLUMNS_STORAGE_KEY = 'axiboard.actions.pendingColumns';

/** The columns kept from an earlier visit; the defaults when there is none or it makes no sense. */
export function loadColumns(): ColumnKey[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(COLUMNS_STORAGE_KEY) || '[]');
    const kept = cleanColumns(Array.isArray(raw) ? raw : []);
    return kept.length ? kept : [...DEFAULT_COLUMNS];
  } catch {
    return [...DEFAULT_COLUMNS];
  }
}

export function saveColumns(columns: readonly ColumnKey[]): void {
  try {
    window.localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(columns));
  } catch {
    /* storage may be unavailable: the choice then lasts until the page closes */
  }
}

/** The grid of the header and of every row: one track for each column shown. */
export function gridTemplate(columns: readonly ColumnKey[]): string {
  return COLUMNS.filter((c) => columns.includes(c.key))
    .map((c) => c.width)
    .join(' ');
}

/** How long a job has waited, as Axirunners' table shows it: seconds under a minute, then minutes, hours, days. */
export function waitedFor(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
