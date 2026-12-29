// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the Pending jobs page: why a job waits (as Axirunners words it), the columns of a row and how long it has
// waited. The desktop's page takes the reasons and the time from here, and has columns of its own. Pure.

type ReasonInfo = { text: string; bucket: 'running' | 'failure' | 'action' | 'waiting' | 'queued' | 'neutral'; hint: string; stuck: boolean };

/** A reason main gives (actions-pending.ts) and how the page says it. `stuck`: the job will not start by itself. */
const REASONS: Readonly<Record<string, ReasonInfo | undefined>> = {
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

/** The words for a reason; the key itself for one this version does not know. */
function reasonInfo(reason: string): ReasonInfo {
  return REASONS[reason] || { text: reason, bucket: 'neutral', hint: '', stuck: false };
}

const COLUMNS = [
  { key: 'waiting', label: 'Waiting', shown: true },
  { key: 'reason', label: 'Why', shown: true },
  { key: 'state', label: 'State', shown: false },
  { key: 'workflow', label: 'Workflow', shown: true },
  { key: 'job', label: 'Job', shown: true },
  { key: 'title', label: 'Title', shown: false },
  { key: 'branch', label: 'Branch', shown: true },
  { key: 'event', label: 'Event', shown: true },
  { key: 'actor', label: 'By', shown: true },
  { key: 'labels', label: 'Needs labels', shown: true },
  { key: 'repository', label: 'Repository', shown: false },
  { key: 'owner', label: 'Owner', shown: false },
  { key: 'link', label: 'Link', shown: true },
] as const;

type ColumnKey = (typeof COLUMNS)[number]['key'];

const DEFAULT_COLUMNS: ColumnKey[] = COLUMNS.filter((c) => c.shown).map((c) => c.key);

/** The columns with `key` shown or hidden, in the table's order. The last one shown stays. */
function toggleColumn(columns: ColumnKey[], key: ColumnKey): ColumnKey[] {
  if (columns.includes(key)) return columns.length > 1 ? columns.filter((k) => k !== key) : columns;
  return COLUMNS.filter((c) => c.key === key || columns.includes(c.key)).map((c) => c.key);
}

/** How long a job has waited: seconds under a minute, then minutes, hours, days. */
function waitedFor(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export { type ReasonInfo, REASONS, reasonInfo, COLUMNS, type ColumnKey, DEFAULT_COLUMNS, toggleColumn, waitedFor };
