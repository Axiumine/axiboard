// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pending jobs page's data: the reasons a job waits (as Axirunners words
// them), the table's columns and which of them the user keeps, and how long a
// job has waited. No React here.
export { REASONS, reasonInfo, waitedFor } from '../../../../../shared/src/actions-pending-model';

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
