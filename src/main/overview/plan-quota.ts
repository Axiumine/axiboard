// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows of a plan in the answer of a CLI's usage endpoint, which claude-auth.ts and codex-auth.ts ask: how much of each
// is used, and when it starts again. The status bar and Stats read the same answers.
import type { QuotaWindow } from '../../../shared/src/overview/sources-project';
import { fieldsOf, isList } from '../../common/unknown-values';
import { isRateLimited } from '../codex-auth';
import { SourceError } from './reading';

const DAY_HOURS = 24;

/** A time as an endpoint writes it, a text or the seconds since 1970, in ms. */
function msOf(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const ms = typeof value === 'number' ? value * 1000 : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** A window, unless the endpoint left out how much of it is used. */
function windowOf(key: string, label: string, used: unknown, resetsAt: unknown): QuotaWindow[] {
  return typeof used === 'number' && Number.isFinite(used) ? [{ key, label, used, resetsAt: msOf(resetsAt) }] : [];
}

const isUsed = ({ used }: QuotaWindow): boolean => used > 0;

const CLAUDE_LABELS = new Map([['session', '5 hours'], ['weekly_all', 'week']]);

/** Those of all the models, then those of one, when it was used. */
export function claudeWindows(answer: unknown): QuotaWindow[] {
  const { limits, five_hour: session, seven_day: week } = fieldsOf(answer);
  const listed = (isList(limits) ? limits : []).map(fieldsOf).flatMap(({ kind, percent, resets_at: resetsAt, scope }) => {
    const known = CLAUDE_LABELS.get(String(kind));
    if (known) return windowOf(known, known, percent, resetsAt);
    const { display_name: model } = fieldsOf(fieldsOf(scope).model);
    const label = typeof model === 'string' && model ? `week, ${model}` : 'week, other';
    return windowOf(label, label, percent, resetsAt).filter(isUsed);
  });
  if (listed.length) return listed;
  return [['5 hours', fieldsOf(session)] as const, ['week', fieldsOf(week)] as const]
    .flatMap(([label, { utilization, resets_at: resetsAt }]) => windowOf(label, label, utilization, resetsAt));
}

/** Codex gives the length of a window, not its name. */
function lengthText(seconds: unknown): string {
  const hours = typeof seconds === 'number' ? Math.round(seconds / 3600) : 0;
  if (hours >= 28 * DAY_HOURS) return 'month';
  if (hours >= 6 * DAY_HOURS) return 'week';
  if (hours >= 2 * DAY_HOURS) return `${Math.round(hours / DAY_HOURS)} days`;
  return hours ? `${hours} hours` : 'plan';
}

function codexWindow(value: unknown, name: string): QuotaWindow[] {
  const { used_percent: used, limit_window_seconds: seconds, reset_at: resetsAt } = fieldsOf(value);
  const label = [lengthText(seconds), name].filter(Boolean).join(', ');
  return windowOf(label, label, used, resetsAt);
}

/** Those of the account, then those a model has of its own, when it was used. */
export function codexWindows(answer: unknown): QuotaWindow[] {
  const { rate_limit: main, additional_rate_limits: extras } = fieldsOf(answer);
  const both = (rate: unknown, name: string): QuotaWindow[] => ['primary_window', 'secondary_window'].flatMap(key => codexWindow(fieldsOf(rate)[key], name));
  const ofModels = (isList(extras) ? extras : []).map(fieldsOf).flatMap(({ limit_name: name, metered_feature: feature, rate_limit: rate }) =>
    both(rate, [name, feature].find((text): text is string => typeof text === 'string' && text !== '') ?? 'other').filter(isUsed));
  return [...both(main, ''), ...ofModels];
}

/** The answer of the endpoint of `cli`, unless it says nothing of the plan. */
export function planAnswer(cli: string, answer: unknown, now: number): unknown {
  if (answer === null || typeof answer !== 'object') throw new SourceError(`${cli} did not say how much of the plan is used.`);
  if (!isRateLimited(answer)) return answer;
  const minutes = Math.max(1, Math.ceil(answer.retryAfterSeconds / 60));
  throw new SourceError(`${cli} was asked too often. It answers again in ${minutes} min.`, { resetAt: now + minutes * 60_000 });
}
