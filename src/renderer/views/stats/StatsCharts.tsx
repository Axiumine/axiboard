// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The charts of the Stats view (stats-view.js): the year's heatmap, the last
// 30 days' bars, the summary cards and the notice under them. They read the
// clock as the legacy view does (`new Date()`), in local time.
import * as React from 'react';
import type { Stats } from './types';
import { present } from '../../../common/present';

/** A day of the object shape: a number, or an object that counts its messages under one of three names. */
type DayData = number | { messageCount?: number; messages?: number; count?: number } | null | undefined;

function countOf(data: DayData): number {
  if (typeof data === 'number') return data;
  return data?.messageCount || data?.messages || data?.count || 0;
}

/** Messages per day, from either shape of dailyActivity. */
export function dailyCounts(stats: Stats): Record<string, number> {
  const rawDaily = stats.dailyActivity || {};
  const dailyMap: Record<string, number> = {};
  if (Array.isArray(rawDaily)) {
    for (const entry of rawDaily) dailyMap[entry.date] = entry.messageCount || 0;
  } else {
    for (const [date, data] of Object.entries(rawDaily)) {
      dailyMap[date] = countOf(data);
    }
  }
  return dailyMap;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['', 'Mon', '', 'Wed', '', 'Fri', ''];
const COL_WIDTH = 16; // 13px cell + 3px gap

/** The Sundays between the two days, each one the start of a week's column. */
function sundays(startDate: Date, endDate: Date): Date[] {
  const weekStarts: Date[] = [];
  const d = new Date(startDate);
  while (d <= endDate) {
    if (d.getDay() === 0) weekStarts.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return weekStarts;
}

/** The weeks a month's name takes: one that ends sooner, as the first of the year in sight may, stays without. */
const LABEL_WEEKS = 2;

/** A month's name over the first week that starts in it. */
function monthLabelsOf(weekStarts: Date[]): React.ReactElement[] {
  const weeks = weekStarts.map((start, week) => ({ week, month: start.getMonth() }));
  const firsts = weeks.filter(({ month }, week) => month !== weeks[week - 1]?.month);
  return firsts
    .filter(({ week }, at) => (firsts[at + 1]?.week ?? weeks.length) - week >= LABEL_WEEKS)
    .map(({ week, month }) => (
      <span key={week} className="heatmap-month-label" style={{ position: 'absolute', left: `${week * COL_WIDTH}px` }}>
        {MONTHS[month]}
      </span>
    ));
}

type Quartiles = { q1: number; q2: number; q3: number };

function quartilesOf(counts: Record<string, number>): Quartiles {
  const nonZero = Object.values(counts)
    .filter((c) => c > 0)
    .sort((a, b) => a - b);
  const q1 = nonZero[Math.floor(nonZero.length * 0.25)] || 1;
  const q2 = nonZero[Math.floor(nonZero.length * 0.5)] || 2;
  const q3 = nonZero[Math.floor(nonZero.length * 0.75)] || 3;
  return { q1, q2, q3 };
}

function heatLevel(count: number, { q1, q2, q3 }: Quartiles): number {
  let level = 0;
  if (count > 0) {
    if (count <= q1) level = 1;
    else if (count <= q2) level = 2;
    else if (count <= q3) level = 3;
    else level = 4;
  }
  return level;
}

/** One cell a day between the two days. */
function heatCells(counts: Record<string, number>, startDate: Date, endDate: Date): React.ReactElement[] {
  const quartiles = quartilesOf(counts);
  const cells: React.ReactElement[] = [];
  const cursor = new Date(startDate);
  while (cursor <= endDate) {
    const dateStr = cursor.toISOString().slice(0, 10);
    const count = counts[dateStr] || 0;
    const level = heatLevel(count, quartiles);
    const displayDate = cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    cells.push(<div key={dateStr} className={`heatmap-cell heatmap-level-${level}`} title={count > 0 ? `${displayDate}: ${count} messages` : `${displayDate}: No activity`}></div>);
    cursor.setDate(cursor.getDate() + 1);
  }
  return cells;
}

/** 52 weeks of days ending today, coloured by quartile. */
export function Heatmap({ counts }: Readonly<{ counts: Record<string, number> }>): React.ReactElement {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dayOfWeek = today.getDay();
  const endDate = new Date(today);
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - (52 * 7 + dayOfWeek));

  const monthLabels = monthLabelsOf(sundays(startDate, endDate));
  const cells = heatCells(counts, startDate, endDate);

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

function shortCount(value: number): string {
  if (value >= 1e6) return (value / 1e6).toFixed(1) + 'M';
  if (value >= 1e3) return (value / 1e3).toFixed(1) + 'K';
  return value.toString();
}

/** The last 30 days, oldest first, with what each one holds and the largest values. */
function dailySeries(stats: Stats) {
  const rawTokens = stats.dailyModelTokens || [];
  const rawActivity = stats.dailyActivity || [];
  const tokenMap: Record<string, number> = {};
  if (Array.isArray(rawTokens)) {
    for (const entry of rawTokens) {
      let total = 0;
      for (const count of Object.values(entry.tokensByModel || {})) total += count;
      tokenMap[entry.date] = total;
    }
  }
  const activityMap: Record<string, { messageCount?: number; toolCallCount?: number }> = {};
  if (Array.isArray(rawActivity)) {
    for (const entry of rawActivity) activityMap[entry.date] = entry;
  }

  const days: string[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }
  const tokenValues = days.map((d) => tokenMap[d] || 0);
  const msgValues = days.map((d) => activityMap[d]?.messageCount || 0);
  const toolValues = days.map((d) => activityMap[d]?.toolCallCount || 0);
  const maxTokens = Math.max(...tokenValues, 1);
  const maxMsgs = Math.max(...msgValues, 1);
  return { days, tokenValues, msgValues, toolValues, maxTokens, maxMsgs };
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

/** The current streak (ending today or before) and the longest, in the last year. */
export function calculateStreak(counts: Record<string, number>): { current: number; longest: number } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let current = 0;
  let longest = 0;
  let streak = 0;
  const d = new Date(today);
  let started = false;
  for (let i = 0; i < 365; i++) {
    const dateStr = d.toISOString().slice(0, 10);
    const count = counts[dateStr] || 0;
    if (count > 0) {
      streak++;
      started = true;
    } else if (started) {
      if (!current) current = streak;
      if (streak > longest) longest = streak;
      streak = 0;
      started = false;
    }
    d.setDate(d.getDate() - 1);
  }
  if (streak > longest) longest = streak;
  if (!current && streak > 0) current = streak;
  return { current, longest };
}

function tokenCount(tokens: number): string {
  if (tokens >= 1e9) return (tokens / 1e9).toFixed(1) + 'B';
  if (tokens >= 1e6) return (tokens / 1e6).toFixed(1) + 'M';
  if (tokens >= 1e3) return (tokens / 1e3).toFixed(1) + 'K';
  return tokens.toLocaleString();
}

/** A card for each model's tokens, input and output together. */
function modelCards(stats: Stats): { value: string; label: string }[] {
  return Object.entries(stats.modelUsage || {}).map(([model, usage]) => {
    const shortName = model.replace(/^claude-/, '').replace(/-\d{8}$/, '');
    const tokens = (usage?.inputTokens || 0) + (usage?.outputTokens || 0);
    return { value: tokenCount(tokens), label: shortName + ' tokens' };
  });
}

/** Sessions, messages, streaks, then each model's tokens. */
export function StatsSummary({ stats, dailyMap }: Readonly<{ stats: Stats; dailyMap: Record<string, number> }>): React.ReactElement {
  const { current, longest } = calculateStreak(dailyMap);
  let totalMessages = 0;
  for (const count of Object.values(dailyMap)) totalMessages += count;
  if (stats.totalMessages && stats.totalMessages > totalMessages) totalMessages = stats.totalMessages;
  const totalSessions = stats.totalSessions || Object.keys(dailyMap).length;
  const cards = [{ value: totalSessions.toLocaleString(), label: 'Total Sessions' }, { value: totalMessages.toLocaleString(), label: 'Total Messages' }, { value: `${current}d`, label: 'Current Streak' }, { value: `${longest}d`, label: 'Longest Streak' }, ...modelCards(stats)];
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
