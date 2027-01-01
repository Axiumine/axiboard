// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dates of the Git Graph, in the formats of its settings.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

/** "1 minute ago", "5 days from now". */
function counted(count: number, unit: string, suffix: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ${suffix}`;
}

function formatRelative(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const suffix = diffMs >= 0 ? 'ago' : 'from now';
  if (abs < 45000) return 'just now';
  if (mins < 60) return counted(mins, 'minute', suffix);
  if (hours < 24) return counted(hours, 'hour', suffix);
  if (days < 30) return counted(days, 'day', suffix);
  const months = Math.round(days / 30.4);
  if (months < 12) return counted(months, 'month', suffix);
  return counted(Math.round(days / 365), 'year', suffix);
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type DateValue = string | number | Date | null | undefined;

/** `new Date(value)`, which reads null as the epoch and undefined as no date. */
const dateOf = (value: DateValue): Date => new Date(value === undefined ? NaN : (value ?? 0));

/** format: 'date-time'|'date-only'|'iso'|'iso-date-only'|'relative'. */
function formatGraphDate(isoValue: DateValue, format = 'date-time', now: Date = new Date()): string {
  const date = dateOf(isoValue);
  if (Number.isNaN(date.getTime())) return '';
  if (format === 'relative') return formatRelative(date, now);
  const y = date.getFullYear();
  const mo = MONTHS[date.getMonth()];
  const d = date.getDate();
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  if (format === 'date-only') return `${d} ${mo} ${y}`;
  if (format === 'iso-date-only') return `${y}-${pad2(date.getMonth() + 1)}-${pad2(d)}`;
  if (format === 'iso') return `${y}-${pad2(date.getMonth() + 1)}-${pad2(d)} ${hh}:${mm}`;
  return `${d} ${mo} ${y} ${hh}:${mm}`;
}

export type { DateValue };

export { formatRelative, formatGraphDate };
