// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Stats view makes of Claude's statistics (get-stats, from its stats cache) and of the facts of an account: the
// year's map by quartile, the last 30 days, the streaks, the totals with the tokens of each model, and the plan and
// credits. The days are counted as the desktop counts them: local midnight, named by its day in UTC.
//
// Shared with Axiboard Server (@axiboard/shared): no DOM, no Node.

import { isList } from './is-record';
import { fieldsOf, readTime } from './quota-bars';

interface HeatDay {
  /** YYYY-MM-DD. */
  date: string;
  day: Date;
  count: number;
  /** 0 for no activity, then the quarter of the busy days it is in. */
  level: number;
}

interface HeatYear {
  /** From a Sunday to today: seven days make a week's column. */
  days: HeatDay[];
  /** The months named over the columns: the week each starts at. */
  months: { week: number; month: number }[];
}

interface Card {
  value: string;
  label: string;
}

/** A day of the object shape: a number, or an object that counts its messages under one of three names. */
function countOf(data: unknown): number {
  if (typeof data === 'number') return data;
  const { messageCount, messages, count } = fieldsOf(data);
  return Number(messageCount || messages || count || 0);
}

/** Messages per day, from either shape of dailyActivity. */
function dailyCounts(stats: unknown): Record<string, number> {
  const raw = fieldsOf(stats)['dailyActivity'] || {};
  if (isList(raw)) return Object.fromEntries(raw.map(fieldsOf).map(({ date, messageCount }) => [String(date), Number(messageCount || 0)]));
  return Object.fromEntries(Object.entries(fieldsOf(raw)).map(([date, data]) => [date, countOf(data)]));
}

function midnight(now: Date): Date {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return today;
}

/** The weeks a month's name takes: one that ends sooner, as the first of the year in sight may, stays without. */
const LABEL_WEEKS = 2;

/** A month's name over the first week that starts in it. */
function monthMarks(days: readonly HeatDay[]): HeatYear['months'] {
  const weeks = days.filter(({ day }) => day.getDay() === 0).map(({ day }, week) => ({ week, month: day.getMonth() }));
  const firsts = weeks.filter(({ month }, week) => month !== weeks[week - 1]?.month);
  return firsts.filter(({ week }, at) => (firsts[at + 1]?.week ?? weeks.length) - week >= LABEL_WEEKS);
}

/** The quarters of the days with activity. */
function quartilesOf(counts: Readonly<Record<string, number>>): [number, number, number] {
  // Not toSorted: the phone's engine does not have it.
  const busy = Object.values(counts)
    .filter((count) => count > 0)
    .sort((a, b) => a - b);
  const at = (share: number, otherwise: number): number => busy[Math.floor(busy.length * share)] || otherwise;
  return [at(0.25, 1), at(0.5, 2), at(0.75, 3)];
}

function heatLevel(count: number, quartiles: readonly number[]): number {
  if (count <= 0) return 0;
  const under = quartiles.findIndex((most) => count <= most);
  return under < 0 ? 4 : under + 1;
}

/** 52 weeks of days ending today, coloured by quartile. */
function heatYear(counts: Readonly<Record<string, number>>, now: Date = new Date()): HeatYear {
  const end = midnight(now);
  const cursor = new Date(end);
  cursor.setDate(cursor.getDate() - (52 * 7 + end.getDay()));
  const quartiles = quartilesOf(counts);
  const days: HeatDay[] = [];
  while (cursor <= end) {
    const date = cursor.toISOString().slice(0, 10);
    const count = counts[date] || 0;
    days.push({ date, day: new Date(cursor), count, level: heatLevel(count, quartiles) });
    cursor.setDate(cursor.getDate() + 1);
  }
  return { days, months: monthMarks(days) };
}

/** The tokens of each day that lists them, and the activity of each day. */
function byDate(stats: unknown): { tokens: Map<string, number>; activity: Map<string, Record<string, unknown>> } {
  const { dailyModelTokens, dailyActivity } = fieldsOf(stats);
  const entries = (list: unknown): Record<string, unknown>[] => (isList(list) ? list.map(fieldsOf) : []);
  const sum = (byModel: unknown): number => Object.values(fieldsOf(byModel)).reduce<number>((total, count) => total + Number(count), 0);
  return {
    tokens: new Map(entries(dailyModelTokens).map((entry) => [String(entry['date']), sum(entry['tokensByModel'])])),
    activity: new Map(entries(dailyActivity).map((entry) => [String(entry['date']), entry])),
  };
}

const LAST_DAYS = 30;

/** The last 30 days, oldest first, with what each one holds and the largest values. */
function dailySeries(stats: unknown, now: Date = new Date()) {
  const { tokens, activity } = byDate(stats);
  const today = midnight(now);
  const days = Array.from({ length: LAST_DAYS }, (_, at) => {
    const day = new Date(today);
    day.setDate(day.getDate() - (LAST_DAYS - 1 - at));
    return day.toISOString().slice(0, 10);
  });
  const tokenValues = days.map((day) => tokens.get(day) || 0);
  const msgValues = days.map((day) => Number(activity.get(day)?.['messageCount'] || 0));
  const toolValues = days.map((day) => Number(activity.get(day)?.['toolCallCount'] || 0));
  return { days, tokenValues, msgValues, toolValues, maxTokens: Math.max(...tokenValues, 1), maxMsgs: Math.max(...msgValues, 1) };
}

function shortCount(value: number): string {
  if (value >= 1e6) return (value / 1e6).toFixed(1) + 'M';
  if (value >= 1e3) return (value / 1e3).toFixed(1) + 'K';
  return value.toString();
}

/** The current streak (ending today or before) and the longest, in the last year. */
function calculateStreak(counts: Readonly<Record<string, number>>, now: Date = new Date()): { current: number; longest: number } {
  const day = midnight(now);
  const runs: number[] = [];
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    if ((counts[day.toISOString().slice(0, 10)] || 0) > 0) streak++;
    else if (streak > 0) {
      runs.push(streak);
      streak = 0;
    }
    day.setDate(day.getDate() - 1);
  }
  if (streak > 0) runs.push(streak);
  return { current: runs[0] ?? 0, longest: Math.max(0, ...runs) };
}

function tokenCount(tokens: number): string {
  if (tokens >= 1e9) return (tokens / 1e9).toFixed(1) + 'B';
  if (tokens >= 1e6) return (tokens / 1e6).toFixed(1) + 'M';
  if (tokens >= 1e3) return (tokens / 1e3).toFixed(1) + 'K';
  return tokens.toLocaleString();
}

/** A card for each model's tokens, input and output together. */
function modelCards(modelUsage: unknown): Card[] {
  return Object.entries(fieldsOf(modelUsage)).map(([model, usage]) => {
    const name = model.replace(/^claude-/, '').replace(/-\d{8}$/, '');
    const { inputTokens, outputTokens } = fieldsOf(usage);
    return { value: tokenCount(Number(inputTokens || 0) + Number(outputTokens || 0)), label: name + ' tokens' };
  });
}

/** Sessions, messages, streaks, then each model's tokens. */
function summaryCards(stats: unknown, counts: Readonly<Record<string, number>>): Card[] {
  const { totalMessages, totalSessions, modelUsage } = fieldsOf(stats);
  const { current, longest } = calculateStreak(counts);
  const counted = Object.values(counts).reduce((total, count) => total + count, 0);
  const messages = Math.max(counted, Number(totalMessages || 0));
  const sessions = Number(totalSessions || Object.keys(counts).length);
  return [{ value: sessions.toLocaleString(), label: 'Total Sessions' }, { value: messages.toLocaleString(), label: 'Total Messages' }, { value: `${current}d`, label: 'Current Streak' }, { value: `${longest}d`, label: 'Longest Streak' }, ...modelCards(modelUsage)];
}

/** The credit balance, as one fact; none for unlimited credits and for a balance of zero. */
function creditFacts(credits: unknown): string[] {
  const { unlimited, balance } = fieldsOf(credits);
  // The service answers the balance as a number or as its text.
  return !unlimited && (typeof balance === 'number' || typeof balance === 'string') && balance !== '0' ? [`Credits: ${balance}`] : [];
}

/** Plan, credit balance, reset credits and when it was all read, as one line. */
function accountFacts(usage: unknown): string[] {
  const { planType, credits, resetCredits } = fieldsOf(usage);
  const facts: string[] = [];
  if (typeof planType === 'string' && planType) facts.push(`Plan: ${planType}`);
  facts.push(...creditFacts(credits));
  if (typeof resetCredits === 'number' && resetCredits) facts.push(`${resetCredits} limit reset${resetCredits !== 1 ? 's' : ''} available`);
  const time = readTime(usage);
  if (time) facts.push(`Read at ${time}`);
  return facts;
}

export type { HeatYear };
export { accountFacts, calculateStreak, dailyCounts, dailySeries, heatYear, shortCount, summaryCards };
