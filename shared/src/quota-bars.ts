// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The quotas of the status bar: what get-usage and get-codex-usage answer, a bar for each limit, as the desktop's status bar
// draws them (its shell/status-bar.ts and StatusBar.tsx).
import { isList } from './is-record';

type QuotaLevel = 'low' | 'mid' | 'high';
type QuotaRow = { short: string; percent: number; level: QuotaLevel; line: string };
type QuotaGroup = { cli: string; account: string | null; rows: QuotaRow[] };

/** A limit as the desktop sends it: only the percentage is always there. */
type Limit = { kind?: unknown; label?: unknown; short?: unknown; model?: unknown; percent: number; reset?: unknown };

const fieldsOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? { ...value } : {});
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const isLimit = (value: unknown): value is Limit => typeof fieldsOf(value).percent === 'number';

/** The limits of an answer, each describing itself; else the session's alone, as older ones had it. */
function limitsOf(usage: unknown): Limit[] {
  const { limits, session, sessionReset } = fieldsOf(usage);
  if (isList(limits) && limits.length) return limits.filter(isLimit);
  return typeof session === 'number' ? [{ kind: 'session', label: 'Current session', percent: session, reset: sessionReset }] : [];
}

/** Codex names its windows by their length; Claude's have a kind, and the weekly one of a model its name. */
function shortLabel({ kind, short, model }: Limit): string {
  if (textOf(short)) return textOf(short);
  if (kind === 'session') return '5h';
  return kind === 'weekly_all' ? 'Week' : textOf(model) || 'Week';
}

function levelOf(percent: number): QuotaLevel {
  if (percent >= 80) return 'high';
  return percent >= 60 ? 'mid' : 'low';
}

/** When an answer was read, as the clock shows it here; null when it does not say, as an older Axiboard does not. */
function readTime(usage: unknown): string | null {
  const { readAt } = fieldsOf(usage);
  return typeof readAt === 'number' && Number.isFinite(readAt) ? new Date(readAt).toTimeString().slice(0, 5) : null;
}

/** The bars of one CLI; null when the computer has none (signed out, switched off, not read). `account` names Claude's, with more than one. */
function quotaGroup(cli: string, usage: unknown, account: string | null = null): QuotaGroup | null {
  const who = account ? `${cli} (${account})` : cli;
  const time = readTime(usage);
  const read = time ? ` — read at ${time}` : '';
  const rows = limitsOf(usage).map((limit): QuotaRow => {
    const short = shortLabel(limit);
    const reset = textOf(limit.reset);
    const resets = reset ? ' — resets ' + reset : '';
    return { short, percent: limit.percent, level: levelOf(limit.percent), line: `${who} — ${textOf(limit.label) || short}: ${limit.percent}%${resets}${read}` };
  });
  return rows.length ? { cli, account, rows } : null;
}

/** Whether a CLI has no quota left: Claude at its 5-hour or weekly window (a model's own leaves the other models), Codex when it says so or a window of the account is full. */
function limitReached(cli: 'claude' | 'codex', usage: unknown): boolean {
  const full = limitsOf(usage).filter((limit) => limit.percent >= 100);
  if (cli === 'claude') return full.some(({ kind }) => kind === 'session' || kind === 'weekly_all');
  return fieldsOf(usage).limitReached === true || full.some((limit) => !limit.model);
}

/** What the tooltip says: a line for each bar. */
const quotaTitle = (groups: readonly QuotaGroup[]): string => groups.flatMap((group) => group.rows.map((row) => row.line)).join('\n');

export type { QuotaLevel, QuotaRow, QuotaGroup };
export { fieldsOf, readTime, quotaGroup, limitReached, quotaTitle };
