// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Usage view says: the limits of each CLI as bars, Claude's activity as a chart, and the accounts.
import type { ClaudeAccountsAnswer } from '@axiboard/shared/remote/dto';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import { limitRows, recentActivity, type LimitRow } from '@axiboard/shared/usage-limits';
import { barText } from '../../ui/bar';
import { columnRows } from '../../ui/chart';
import type { Loaded } from '../../ui/hooks';
import type { Line } from '../../ui/styled-lines';

const DAYS = 14;
const CHART_ROWS = 6;

type Read = Pick<Loaded<unknown>, 'data' | 'error' | 'loading'>;

/** The account shown: the one chosen, else the one in front; null with only one account. */
export function accountOf(answer: ClaudeAccountsAnswer | undefined, chosen: string | undefined): string | null {
  if (!answer || answer.accounts.length < 2) return null;
  const found = answer.accounts.find(({ id }) => id === chosen);
  return found ? found.id : answer.current;
}

/** The account after the one shown, around. */
export function nextAccount(answer: ClaudeAccountsAnswer, shown: string): string | undefined {
  const at = answer.accounts.findIndex(({ id }) => id === shown);
  return answer.accounts[(at + 1) % answer.accounts.length]?.id;
}

function barLines(row: LimitRow, width: number): Line[] {
  const size = Math.max(10, Math.min(40, width - 12));
  const tone = row.warning ? ('warning' as const) : undefined;
  const lines: Line[] = [{ text: `  ${row.label}` }, { text: `  ${barText(row.percent / 100, size)} ${row.percent}%${row.warning ? ' !' : ''}`, tone }];
  return row.reset ? [...lines, { text: `  Resets ${row.reset}`, tone: 'muted' }] : lines;
}

/** The limits of one CLI under its name, or why there are none. */
export function limitLines(title: string, read: Read, width: number): Line[] {
  const head: Line = { text: title, tone: 'accent', strong: true };
  if (read.data === undefined && read.loading) return [head, { text: '  Loading…', tone: 'muted' }];
  if (read.error) return [head, { text: `  ${read.error}`, tone: 'danger' }];
  const { rows, readAt, note } = limitRows(read.data);
  const muted = (text: string | undefined): Line[] => (text ? [{ text: `  ${text}`, tone: 'muted' }] : []);
  return [head, ...muted(note), ...rows.flatMap((row) => barLines(row, width)), ...muted(readAt && `Read at ${readAt}`)];
}

const dayText = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function totalsText(stats: Record<string, unknown>): string {
  const { totalSessions, totalMessages, firstSessionDate } = stats;
  const sessions = typeof totalSessions === 'number' ? `${totalSessions} sessions` : null;
  const messages = typeof totalMessages === 'number' ? `${totalMessages} messages` : null;
  const since = typeof firstSessionDate === 'string' ? `since ${new Date(firstSessionDate).toLocaleDateString('en-US')}` : null;
  return [sessions, messages, since].filter(Boolean).join(' · ');
}

/** What the chart shows: how many days, the busiest one, and up to when. */
function captionText(most: number, upTo: string | null): string {
  const days = `Messages per day, ${DAYS} days`;
  const until = upTo ? `up to ${dayText(upTo)}` : '';
  const busiest = `${most} at most`;
  return '  ' + [days, busiest, until].filter(Boolean).join(', ');
}

/** Claude's activity: its totals and the messages of the last days, up to the day they were last worked out. */
export function activityLines(read: Read, today: string): Line[] {
  if (read.error) return [{ text: `Claude activity: ${read.error}`, tone: 'danger' }];
  if (!read.data)
    return read.loading
      ? []
      : [
          { text: 'Claude activity', tone: 'accent', strong: true },
          { text: '  No statistics yet.', tone: 'muted' },
        ];
  const stats = fieldsOf(read.data);
  const upTo = typeof stats['lastComputedDate'] === 'string' ? stats['lastComputedDate'] : null;
  const days = recentActivity(stats, DAYS, upTo ?? today);
  const chart = columnRows(
    days.map((day) => day.messages),
    CHART_ROWS,
  );
  const [first, last] = [days.slice(0, 1), days.slice(-1)].map((ends) => ends.map((day) => dayText(day.date)).join(''));
  const most = Math.max(0, ...days.map((day) => day.messages));
  return [{ text: 'Claude activity', tone: 'accent', strong: true }, { text: `  ${totalsText(stats)}`, tone: 'muted' }, ...chart.map((row) => ({ text: `  ${row}` })), { text: `  ${first}${' '.repeat(Math.max(1, DAYS * 3 - 1 - 12))}${last}`, tone: 'muted' }, { text: captionText(most, upTo), tone: 'muted' }];
}

/** The accounts of Claude Code, the one shown marked; nothing when the engine does not tell them. */
export function accountLines(answer: ClaudeAccountsAnswer | undefined, shown: string | null): Line[] {
  if (!answer) return [];
  const rows = answer.accounts.map((account): Line => {
    const mark = account.id === shown ? '●' : ' ';
    return { text: `  ${mark} ${account.label}${account.signedIn ? '' : ' (not signed in)'}` };
  });
  return [{ text: 'Claude accounts', tone: 'accent', strong: true }, ...rows, { text: '  Claude Code keeps one account in each folder (CLAUDE_CONFIG_DIR).', tone: 'muted' }];
}
