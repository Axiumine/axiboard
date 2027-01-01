// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Stats view says of the limits of each CLI, as bars with the facts of the account, and of the accounts of
// Claude Code.
import type { ClaudeAccountsAnswer } from '@axiboard/shared/remote/dto';
import { accountFacts } from '@axiboard/shared/stats-model';
import { limitRows, type LimitRow } from '@axiboard/shared/usage-limits';
import { barText } from '../../ui/bar';
import type { Loaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import type { Line } from '../../ui/styled-lines';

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

/** Plan, credits and limit resets of the account, on one line. */
function factLines(usage: unknown): Line[] {
  const facts = accountFacts(usage);
  return facts.length ? [{ text: `  ${plainText(facts.join(' · '))}`, tone: 'muted' }] : [];
}

/** The limits of one CLI under its name, or why there are none. */
export function limitLines(title: string, read: Read, width: number): Line[] {
  const head: Line = { text: title, tone: 'accent', strong: true };
  if (read.data === undefined && read.loading) return [head, { text: '  Loading…', tone: 'muted' }];
  if (read.error) return [head, { text: `  ${read.error}`, tone: 'danger' }];
  const { rows, note } = limitRows(read.data);
  return [head, ...(note ? [{ text: `  ${note}`, tone: 'muted' as const }] : []), ...rows.flatMap((row) => barLines(row, width)), ...factLines(read.data)];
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
