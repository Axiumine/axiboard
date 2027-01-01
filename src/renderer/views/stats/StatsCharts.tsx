// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The charts of the Stats view (stats-view.js): the year's heatmap, the last
// 30 days' bars, the summary cards and the notice under them. They read the
// clock as the legacy view does (`new Date()`), in local time.
import * as React from 'react';
import { dailySeries, heatYear, shortCount, summaryCards } from '../../../../shared/src/stats-model';
import type { HeatYear } from '../../../../shared/src/stats-model';
import type { Stats } from './types';
import { present } from '../../../common/present';

export { calculateStreak, dailyCounts } from '../../../../shared/src/stats-model';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['', 'Mon', '', 'Wed', '', 'Fri', ''];
const COL_WIDTH = 16; // 13px cell + 3px gap

/** A month's name over each week that starts one. */
function monthLabelsOf(months: HeatYear['months']): React.ReactElement[] {
  return months.map(({ week, month }) => (
    <span key={week} className="heatmap-month-label" style={{ position: 'absolute', left: `${week * COL_WIDTH}px` }}>
      {MONTHS[month]}
    </span>
  ));
}

/** One cell a day. */
function heatCells(days: HeatYear['days']): React.ReactElement[] {
  return days.map(({ date, day, count, level }) => {
    const displayDate = day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return <div key={date} className={`heatmap-cell heatmap-level-${level}`} title={count > 0 ? `${displayDate}: ${count} messages` : `${displayDate}: No activity`}></div>;
  });
}

/** 52 weeks of days ending today, coloured by quartile. */
export function Heatmap({ counts }: Readonly<{ counts: Record<string, number> }>): React.ReactElement {
  const year = heatYear(counts);
  const monthLabels = monthLabelsOf(year.months);
  const cells = heatCells(year.days);

  return (
    <div className="heatmap-container">
      <div className="heatmap-month-labels" style={{ position: 'relative', height: '16px' }}>
        {monthLabels}
      </div>
      <div className="heatmap-grid-wrapper">
        <div className="heatmap-day-labels">
          {DAY_NAMES.map((name, i) => (
            <div key={i} className="heatmap-day-label">
              {name}
            </div>
          ))}
        </div>
        <div className="heatmap-grid">{cells}</div>
      </div>
      <div className="heatmap-legend">
        <span className="heatmap-legend-label">Less</span>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={`heatmap-legend-cell heatmap-level-${i}`}></div>
        ))}
        <span className="heatmap-legend-label">More</span>
      </div>
    </div>
  );
}

/** Tokens and messages of the last 30 days, one column a day. */
export function DailyBarChart({ stats }: Readonly<{ stats: Stats }>): React.ReactElement {
  const { days, tokenValues, msgValues, toolValues, maxTokens, maxMsgs } = dailySeries(stats);

  return (
    <div className="daily-chart-container">
      <div className="daily-chart-title">Last 30 days</div>
      <div className="daily-chart">
        {days.map((day, i) => {
          const tokens = present(tokenValues[i], 'tokens of the day');
          const msgs = present(msgValues[i], 'messages of the day');
          const pct = (tokens / maxTokens) * 100;
          const msgPct = (msgs / maxMsgs) * 100;
          const d = new Date(day);
          const dayLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          return (
            <div key={day} className="daily-chart-col" title={`${dayLabel}\n${shortCount(tokens)} tokens\n${msgs} messages\n${toolValues[i]} tool calls`}>
              <div className="daily-chart-bar" style={{ height: `${Math.max(pct, tokens > 0 ? 3 : 0)}%` }}></div>
              <div className="daily-chart-bar-msgs" style={{ height: `${Math.max(msgPct, msgs > 0 ? 3 : 0)}%` }}></div>
              <div className="daily-chart-label">{d.getDate().toString()}</div>
            </div>
          );
        })}
      </div>
      <div className="daily-chart-legend">
        <span className="daily-chart-legend-dot tokens"></span>
        {' Tokens '}
        <span className="daily-chart-legend-dot msgs"></span>
        {' Messages'}
      </div>
    </div>
  );
}

/** Sessions, messages, streaks, then each model's tokens. */
export function StatsSummary({ stats, dailyMap }: Readonly<{ stats: Stats; dailyMap: Record<string, number> }>): React.ReactElement {
  const cards = summaryCards(stats, dailyMap);
  return (
    <div className="stats-summary">
      {cards.map((card, i) => (
        <div key={i} className="stat-card">
          <span className="stat-card-value">{card.value}</span>
          <span className="stat-card-label">{card.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Where the numbers come from. */
export function StatsNotice({ stats }: Readonly<{ stats: Stats }>): React.ReactElement {
  const lastDate = stats.lastComputedDate || 'unknown';
  return (
    <div className="stats-notice">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ verticalAlign: '-2px', marginRight: '6px', flexShrink: 0 }}>
        <circle cx="8" cy="8" r="7" />
        <line x1="8" y1="5" x2="8" y2="9" />
        <circle cx="8" cy="11.5" r="0.5" fill="currentColor" stroke="none" />
      </svg>
      {`Data sourced from Claude’s stats cache (last updated ${lastDate}).`}
    </div>
  );
}
