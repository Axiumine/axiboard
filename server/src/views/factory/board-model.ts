// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory view's first screen as lines and rows: the run bar, the report, what waits for the user and the board by stage.
import { boardOf, inboxOf, reportOf, type JobRow } from '@axiboard/shared/factory-jobs-rows';
import { pauseLine, openAppNote, runView, type FullState } from '@axiboard/shared/factory-run-view';
import { RUN_TEXT } from '@axiboard/shared/factory-run-text';
import { REPORT_TITLE } from '@axiboard/shared/factory-board-model';
import { plainLines, plainText } from '../../ui/plain-text';
import type { Line } from '../../ui/styled-lines';
import type { Tone } from '../../ui/tone';

/** How the factory is, what it takes and how far it goes alone. */
export function runLines(state: FullState): Line[] {
  const view = runView(state);
  const note = openAppNote(view.autonomy, state.platform);
  const held = state.paused || view.chips.length > 0;
  return [
    { text: view.headline, tone: held ? 'warning' : 'accent', strong: true },
    ...view.notes.map((text): Line => ({ text, tone: 'warning' })),
    ...view.providerPauses.map((pause): Line => ({ text: pauseLine(pause), tone: 'warning' })),
    { text: `${view.slots} · ${view.quota} · ${view.today}`, tone: 'muted' },
    { text: `${RUN_TEXT.autonomy}: ${view.autonomyLabel}. ${view.autonomyNote}`, tone: 'muted' },
    ...(note ? [{ text: note, tone: 'muted' as const }] : []),
  ];
}

/** "While you were away": its groups with their rows. */
export function reportLines(state: FullState): Line[] {
  const groups = reportOf(state);
  if (!groups) return [];
  return plainLines([{ text: REPORT_TITLE, tone: 'accent', strong: true }, ...groups.flatMap((group): Line[] => [{ text: group.uncounted ? group.label : `${group.label} · ${group.rows.length}`, strong: true }, ...group.rows.map((row) => ({ text: `  ${[row.title, row.note].filter(Boolean).join(': ')}` }))])]);
}

export type BoardItem = {
  key: string;
  title: string;
  detail?: string;
  mark?: string;
  tone?: Tone;
  jobId?: string;
  /** A row of what waits for the user. */
  asks?: true;
  /** A heading, or the count of what is left out: the cursor passes over it. */
  heading?: true;
};

const jobDetail = (row: JobRow): string => [row.source, row.stage, row.risk, row.round, row.reason, row.waiting, ...row.chips.map((chip) => chip.text), row.cost, row.age, row.pr, row.active ? 'Active' : null].filter(Boolean).join(' · ');

function toneOf(row: JobRow): Tone {
  if (row.reason) return 'danger';
  return row.active ? 'ok' : 'muted';
}

/** A row as it is drawn: a title or a question of an issue carries no control characters to the screen. */
function plainItem(item: BoardItem): BoardItem {
  const detail = item.detail === undefined ? {} : { detail: plainText(item.detail) };
  return { ...item, title: plainText(item.title), ...detail };
}

function inboxItems(state: FullState): BoardItem[] {
  return inboxOf(state.jobs).flatMap((part) => [
    { key: `part:${part.key}`, title: `${part.label} · ${part.rows.length}`, tone: 'warning' as const, heading: true as const },
    ...part.rows.map((row) => ({ key: `ask:${row.id}`, jobId: row.id, asks: true as const, mark: '!', tone: 'warning' as const, title: row.title, detail: [row.source, row.reason, row.question, row.pr ? `PR #${row.pr.number}` : ''].filter(Boolean).join(' · ') })),
  ]);
}

/** What waits for the user first, then the columns of the board; a heading over each. */
export function boardItems(state: FullState, now: number, showAll: boolean): BoardItem[] {
  const columns = boardOf(state, now, showAll).flatMap((column): BoardItem[] => [
    { key: `column:${column.key}`, title: `${column.label} · ${column.rows.length + column.more}`, tone: 'accent', heading: true },
    ...column.rows.map((row) => ({ key: row.id, jobId: row.id, mark: row.active ? '●' : ' ', tone: toneOf(row), title: row.title, detail: jobDetail(row) })),
    ...(column.more > 0 ? [{ key: 'more', title: `${column.more} more finished jobs: press z`, tone: 'muted' as const, heading: true as const }] : []),
  ]);
  return [...inboxItems(state), ...columns].map(plainItem);
}
