// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude's activity as the desktop's Stats draws it, with characters: the map of the year (a week a column, darker for a
// busier day), the last 30 days of tokens and messages, the totals with the streaks, and where the numbers come from.
import { dailyCounts, dailySeries, heatYear, shortCount, summaryCards, type HeatYear } from '@axiboard/shared/stats-model';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import type { ReactNode } from 'react';
import { columnRows } from '../../ui/chart';
import type { Loaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { StyledLines, type Line } from '../../ui/styled-lines';
import { useTheme } from '../../ui/theme';

/** Three letters a month. */
const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';
const WEEKDAYS = ['', 'Mon', '', 'Wed', '', 'Fri', ''];
/** A day of each level, told apart also with no colour. */
const CELLS = '·░▒▓█';
/** The room of the days' names, before the weeks. */
const NAMES = 4;
const CHART_ROWS = 4;

/** Cells of one level side by side: one piece of one colour. */
interface Run {
  readonly busy: boolean;
  text: string;
}

function weekdayRuns(days: HeatYear['days'], weekday: number, first: number): Run[] {
  const runs: Run[] = [];
  for (const { level } of days.slice(first * 7).filter((_, at) => at % 7 === weekday)) {
    const cell = CELLS.charAt(level);
    const last = runs.at(-1);
    if (last?.busy === level > 0) last.text += cell;
    else runs.push({ busy: level > 0, text: cell });
  }
  return runs;
}

/** Each month's name over its first week, where the one before left room. */
function monthLine(months: HeatYear['months'], first: number): string {
  let line = '';
  for (const { week, month } of months) {
    const at = week - first;
    if (at >= line.length) line = `${line.padEnd(at)}${MONTHS.slice(month * 3, month * 3 + 3)} `;
  }
  return line.trimEnd();
}

/** The year, as many of its latest weeks as `width` takes. */
function Year({ year, width }: Readonly<{ year: HeatYear; width: number }>): ReactNode {
  const theme = useTheme();
  const weeks = Math.ceil(year.days.length / 7);
  const first = Math.max(0, weeks - Math.max(1, width - NAMES - 2));
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1}>
      <text flexShrink={0} wrapMode="none" fg={theme.muted}>
        {`${' '.repeat(NAMES)}${monthLine(year.months, first)}`}
      </text>
      {WEEKDAYS.map((name, weekday) => (
        <text key={weekday} flexShrink={0} wrapMode="none" fg={theme.muted}>
          {name.padEnd(NAMES)}
          {weekdayRuns(year.days, weekday, first).map((run, at) => (
            <span key={at} fg={run.busy ? theme.accent : theme.muted}>
              {run.text}
            </span>
          ))}
        </text>
      ))}
      <text flexShrink={0} wrapMode="none" fg={theme.muted}>{`${' '.repeat(NAMES)}Less ${Array.from(CELLS).join(' ')} More`}</text>
    </box>
  );
}

const dayText = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Tokens and messages of the last 30 days, a column a day: spaced where there is room. */
export function monthLines(stats: unknown, width: number): Line[] {
  const { days, tokenValues, msgValues, toolValues } = dailySeries(stats);
  const gap = width >= days.length * 2 + 2 ? ' ' : '';
  const chart = (values: readonly number[], tone: Line['tone']): Line[] => columnRows(values, CHART_ROWS, 1, gap).map((row) => ({ text: `  ${row}`, tone }));
  const columns = days.length * (1 + gap.length) - gap.length;
  const from = days.slice(0, 1).map(dayText).join('');
  const to = days.slice(-1).map(dayText).join('');
  const tools = toolValues.reduce((total, count) => total + count, 0);
  return [
    { text: 'Last 30 days', tone: 'accent', strong: true },
    ...chart(tokenValues, 'accent'),
    { text: `  Tokens per day, ${shortCount(Math.max(0, ...tokenValues))} at most`, tone: 'muted' },
    ...chart(msgValues, 'ok'),
    { text: `  Messages per day, ${Math.max(0, ...msgValues)} at most · ${tools} tool calls in all`, tone: 'muted' },
    { text: `  ${from}${' '.repeat(Math.max(1, columns - from.length - to.length))}${to}`, tone: 'muted' },
  ];
}

/** Sessions, messages and streaks, then the tokens of each model: two on a line, which fits a narrow terminal. */
export function cardLines(stats: unknown): Line[] {
  const cards = summaryCards(stats, dailyCounts(stats)).map(({ label, value }) => `${plainText(label)}: ${value}`);
  return Array.from({ length: Math.ceil(cards.length / 2) }, (_, row) => ({ text: `  ${cards.slice(row * 2, row * 2 + 2).join(' · ')}` }));
}

/** Where the numbers come from: under the limits, as on the desktop. */
export function noticeLines(stats: unknown): Line[] {
  if (!stats) return [];
  const { lastComputedDate } = fieldsOf(stats);
  const last = typeof lastComputedDate === 'string' && lastComputedDate ? plainText(lastComputedDate) : 'unknown';
  return [{ text: `  Data sourced from Claude’s stats cache (last updated ${last}).`, tone: 'muted' }, { text: '' }];
}

/** What stands for the activity while there is none to draw. */
function Missing({ read }: Readonly<{ read: Pick<Loaded<unknown>, 'error' | 'loading'> }>): ReactNode {
  if (read.error) return <Message text={`Claude activity: ${read.error}`} tone="danger" />;
  return read.loading ? null : <Message text="No stats data found. Run some sessions first." />;
}

export function Activity({ read, width }: Readonly<{ read: Pick<Loaded<unknown>, 'data' | 'error' | 'loading'>; width: number }>): ReactNode {
  const { data, error } = read;
  if (!data) return <Missing read={read} />;
  return (
    <>
      {error ? <Message text={`Claude activity: ${error}`} tone="danger" /> : null}
      <Year year={heatYear(dailyCounts(data))} width={width} />
      <StyledLines lines={[{ text: '' }, ...monthLines(data, width), { text: '' }, ...cardLines(data), { text: '' }]} />
    </>
  );
}
