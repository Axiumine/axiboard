// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One rate-limit panel per CLI (buildUsageSection in stats-view.js): its
// title and refresh button, then the limits as bars, or the notice of an
// error or a rate limit, and the account facts Codex reports.
import * as React from 'react';
import { maybe } from '../../../common/maybe';
import type { Panel } from './StatsView';
import type { Usage } from './types';

const REFRESH_ICON = (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
  </svg>
);

type Item = { label?: string | undefined; pct: number | null | undefined; reset?: string | undefined };

/** The API's self-describing `limits` rows, or the flat keys of an older answer. */
export function usageItems(usage: Usage): Item[] {
  if (Array.isArray(usage.limits) && usage.limits.length) {
    return usage.limits.map((l) => ({ label: l.label, pct: l.percent, reset: l.reset }));
  }
  return [
    { label: 'Current session', pct: usage.session, reset: usage.sessionReset },
    { label: 'Week (all models)', pct: usage.weekAll, reset: usage.weekAllReset },
    { label: 'Week (Sonnet)', pct: usage.weekSonnet, reset: usage.weekSonnetReset },
    { label: 'Week (Opus)', pct: usage.weekOpus, reset: usage.weekOpusReset },
  ];
}

/** Plan, credit balance and reset credits, as one line. */
export function accountFacts(usage: Usage): string[] {
  const facts: string[] = [];
  if (usage.planType) facts.push(`Plan: ${usage.planType}`);
  if (usage.credits && !usage.credits.unlimited && usage.credits.balance != null && usage.credits.balance !== '0') facts.push(`Credits: ${usage.credits.balance}`);
  if (usage.resetCredits) facts.push(`${usage.resetCredits} limit reset${usage.resetCredits !== 1 ? 's' : ''} available`);
  return facts;
}

export function rateLimitText(usage: Usage): string {
  if (!usage._rateLimited) return usage.message || 'Could not fetch usage data.';
  const secs = usage.retryAfterSeconds || 0;
  if (secs > 0) {
    const mins = Math.ceil(secs / 60);
    return `Usage API rate limited. Try again in ~${mins} min${mins !== 1 ? 's' : ''}.`;
  }
  return 'Usage API rate limited. Try again later.';
}

/** One limit as a bar; nothing for a limit with no value. */
function usageCard(item: Item, key: number): React.ReactElement | null {
  if (item.pct === undefined || item.pct === null) return null;
  const pct = item.pct;
  return (
    <div className="usage-card" key={key}>
      <div className="usage-card-header">
        <span className="usage-card-label">{item.label}</span>
        <span className="usage-card-pct">{`${pct}%`}</span>
      </div>
      <div className="usage-track">
        <div className={'usage-fill' + (pct >= 80 ? ' usage-fill-high' : '')} style={{ width: `${Math.min(Math.max(pct, 1), 100)}%` }}></div>
      </div>
      {item.reset ? <div className="usage-card-reset">{'Resets ' + item.reset}</div> : null}
    </div>
  );
}

export function UsageSection({ panel, onFresh }: Readonly<{ panel: Panel; onFresh: (panel: Panel, fresh: Usage) => void }>): React.ReactElement {
  const { usage, runtime, title } = panel;
  const [busy, setBusy] = React.useState(false);

  const refresh = async () => {
    setBusy(true);
    try {
      const fresh = maybe(await panel.refetch());
      if (fresh && Object.keys(fresh).length) onFresh(panel, fresh);
    } catch {
      /* the panel stays as it is */
    }
    setBusy(false);
  };

  const titleRow = (
    <div className="usage-title-row">
      <div className="daily-chart-title">{title}</div>
      <button
        className={busy ? 'usage-refresh-btn usage-refresh-spinning' : 'usage-refresh-btn'}
        title="Refresh usage"
        disabled={busy}
        onClick={() => {
          void refresh();
        }}
      >
        {REFRESH_ICON}
      </button>
    </div>
  );

  if (usage._rateLimited || usage._error) {
    return (
      <div className={`usage-container usage-container-${runtime}`}>
        {titleRow}
        <div className="usage-rate-limited">{rateLimitText(usage)}</div>
      </div>
    );
  }

  const facts = accountFacts(usage);
  return (
    <div className={`usage-container usage-container-${runtime}`}>
      {titleRow}
      <div className="usage-grid">{usageItems(usage).map((item, i) => usageCard(item, i))}</div>
      {facts.length ? <div className="usage-card-reset usage-account-facts">{facts.join(' · ')}</div> : null}
    </div>
  );
}
