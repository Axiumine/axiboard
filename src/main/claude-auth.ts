// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of a Claude plan is used, as the status bar and Stats show it, from what Claude Code answers (claude-usage.ts).

import { asText, formatResetTime } from './codex-auth';
import { fieldsOf, messageOf, isList } from '../common/unknown-values';

/** What Claude Code answers, as far as this module reads it. */
interface ApiUsage {
  limits?: unknown;
  [bucket: string]: unknown;
}

export interface MappedLimit {
  kind: string | null;
  label: string;
  model: string | null;
  percent: number;
  reset: string | null;
  severity: string;
}

type UsageResult = Record<string, unknown> & { limits?: MappedLimit[] };

function mapBucket(apiUsage: ApiUsage, apiKey: string, usageKey: string, usage: UsageResult): void {
  try {
    const u = fieldsOf(apiUsage[apiKey]);
    if (u.utilization === null || u.utilization === undefined) return;
    usage[usageKey] = Math.floor(Number(u.utilization));
    if (u.resets_at) usage[usageKey + 'Reset'] = formatResetTime(u.resets_at);
  } catch (err) {
    console.error('[claude-auth] Error mapping bucket', apiKey, messageOf(err));
  }
}

/** What the status bar calls a row of `limits`. */
function limitLabel(kind: unknown, model: string | null): string {
  if (kind === 'session') return 'Current session';
  if (kind === 'weekly_all') return 'Week (all models)';
  return model ? `Week (${model})` : 'Week';
}

/** A row of the `limits`, as it is listed. */
function limitRow(l: Record<string, unknown>): MappedLimit {
  const named = fieldsOf(fieldsOf(l.scope).model).display_name;
  const model = named ? asText(named) : null;
  return {
    kind: l.kind ? asText(l.kind) : null,
    label: limitLabel(l.kind, model),
    model,
    percent: Math.floor(Number(l.percent)),
    reset: l.resets_at ? formatResetTime(l.resets_at) : null,
    severity: asText(l.severity || 'normal'),
  };
}

/**
 * Map the API's `limits` array into a renderable list.
 *
 * The per-model top-level buckets this file used to read — seven_day_sonnet,
 * seven_day_opus, and a set of codenamed ones — now come back `null`. The live
 * data moved into `limits`, which is self-describing: each row carries its own
 * `kind`, `percent`, `resets_at`, and, for model-scoped windows, the model's
 * display name. Reading that means new models show up on their own instead of
 * needing a new key added here every time one ships.
 */
function mapLimits(apiUsage: ApiUsage, usage: UsageResult): void {
  const rows = (isList(apiUsage.limits) ? apiUsage.limits : []).map(fieldsOf);
  const out = rows.filter((l) => l.percent !== null && l.percent !== undefined).map(limitRow);
  if (out.length) usage.limits = out;
}

export function transformUsageResponse(answer: unknown): UsageResult {
  const apiUsage: ApiUsage = fieldsOf(answer);
  const usage: UsageResult = {};
  // Legacy flat keys — kept because existing callers read usage.session /
  // usage.weekAll directly. five_hour and seven_day are still populated by the
  // API; the two model-specific ones are not, and are left in only so an older
  // response shape still maps.
  mapBucket(apiUsage, 'five_hour', 'session', usage);
  mapBucket(apiUsage, 'seven_day', 'weekAll', usage);
  mapBucket(apiUsage, 'seven_day_sonnet', 'weekSonnet', usage);
  mapBucket(apiUsage, 'seven_day_opus', 'weekOpus', usage);

  mapLimits(apiUsage, usage);

  // Backfill the legacy keys from `limits` if the flat buckets ever go null too,
  // so the status bar and any other flat-key reader keep working.
  for (const l of usage.limits || []) {
    if (l.kind === 'session' && usage.session === undefined) {
      usage.session = l.percent;
      if (l.reset) usage.sessionReset = l.reset;
    }
    if (l.kind === 'weekly_all' && usage.weekAll === undefined) {
      usage.weekAll = l.percent;
      if (l.reset) usage.weekAllReset = l.reset;
    }
  }
  return usage;
}
