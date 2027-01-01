// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "While you are away" as the rows of one list: the branches to review, what waits for tonight, the sessions that wait
// and the last morning summary. The words are the desktop's (@axiboard/shared/agents-away-unattended).
import { AWAY_WORDS, MORNING_KINDS, nightDetail } from '@axiboard/shared/agents-away-unattended';
import type { MorningRow, NightItemView, NightStatus, UnattendedState, WaitView } from '@axiboard/shared/remote/dto-agents-unattended';
import type { ListRow } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';

export type AwayRow =
  | { readonly kind: 'heading'; readonly id: string; readonly title: string }
  | { readonly kind: 'empty'; readonly id: string; readonly title: string }
  | { readonly kind: 'item'; readonly id: string; readonly item: NightItemView }
  | { readonly kind: 'wait'; readonly id: string; readonly wait: WaitView }
  | { readonly kind: 'morning'; readonly id: string; readonly row: MorningRow };

/** What others wrote, on one line and with nothing a terminal would take for a command. */
export const line = (text: string): string => plainText(text).replaceAll('\n', ' ');

function section(title: string, empty: string, rows: readonly AwayRow[]): AwayRow[] {
  const none: AwayRow = { kind: 'empty', id: `empty:${title}`, title: empty };
  return [{ kind: 'heading', id: `heading:${title}`, title }, ...(rows.length ? rows : [none])];
}

export function awayRows({ night, waits }: UnattendedState, summary: readonly MorningRow[]): AwayRow[] {
  const items = (wanted: (status: NightStatus) => boolean): AwayRow[] => night.filter((item) => wanted(item.status)).map((item) => ({ kind: 'item', id: `item:${item.id}`, item }));
  return [
    ...section(
      AWAY_WORDS.review,
      AWAY_WORDS.noReview,
      items((status) => status === 'review'),
    ),
    ...section(
      AWAY_WORDS.tonight,
      AWAY_WORDS.noTonight,
      items((status) => status !== 'review' && status !== 'cancelled'),
    ),
    ...section(
      AWAY_WORDS.waits,
      AWAY_WORDS.noWaits,
      waits.map((wait) => ({ kind: 'wait', id: `wait:${wait.id}`, wait })),
    ),
    ...section(
      AWAY_WORDS.summary,
      AWAY_WORDS.noSummary,
      summary.map((row, at) => ({ kind: 'morning', id: `morning:${at}`, row })),
    ),
  ];
}

const MARKS: Readonly<Record<NightStatus, Pick<ListRow, 'mark' | 'tone'>>> = {
  queued: { mark: '·', tone: 'muted' },
  running: { mark: '●', tone: 'ok' },
  review: { mark: '✓', tone: 'accent' },
  failed: { mark: '✗', tone: 'danger' },
  missed: { mark: '✗', tone: 'warning' },
  cancelled: { mark: '·', tone: 'muted' },
};

/** What the row of the selected one says in full, under the list. */
export function awayText(row: AwayRow): string {
  if (row.kind === 'item') return `${line(row.item.text)}\n${line(nightDetail(row.item))}`;
  if (row.kind === 'wait') return `${line(row.wait.session)}\nWaits ${line(row.wait.text)}`;
  if (row.kind === 'morning') return `${MORNING_KINDS[row.row.kind]}: ${line(row.row.text)}`;
  return row.title;
}

export function listRow(row: AwayRow): ListRow {
  if (row.kind === 'heading') return { title: row.title, tone: 'accent' };
  if (row.kind === 'empty') return { title: row.title, tone: 'muted', indent: 2 };
  if (row.kind === 'item') return { title: line(row.item.text), detail: line(nightDetail(row.item)), ...MARKS[row.item.status] };
  if (row.kind === 'wait') return { title: line(row.wait.session), detail: `Waits ${line(row.wait.text)}`, mark: '◷', tone: 'warning' };
  return { title: line(row.row.text), detail: MORNING_KINDS[row.row.kind], mark: '·' };
}

/** The session of a row; null where it has none. */
export function sessionOfRow(row: AwayRow): string | null {
  if (row.kind === 'item') return row.item.sessionId;
  if (row.kind === 'wait') return row.wait.sessionId;
  return row.kind === 'morning' ? row.row.sessionId : null;
}
