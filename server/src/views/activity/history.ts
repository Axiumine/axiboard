// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history": which parts, for which period, as the desktop's dialog asks, and where the file is written.
import { HISTORY_SECTIONS, historyUnavailable } from '@axiboard/shared/activity-text';
import type { ActivitySettings, HistorySection } from '@axiboard/shared/activity-types';
import { dayStart, HISTORY_PERIODS, rangeReversed, requestOf, type HistoryChoice } from '@axiboard/shared/history-request';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { accepted } from '../../ui/attempt';
import type { Choice, Dialogs } from '../../ui/contract';
import type { Shell } from '../../ui/hooks';
import type { Link } from '../../link/link';
import { pickMany } from '../forges/dialogs';

/** The whole of a file the engine wrote, piece by piece; it is thrown away there after. */
async function readWhole(link: Link, download: string, size: number): Promise<Buffer> {
  const pieces: Buffer[] = [];
  let read = 0;
  try {
    while (read < size) {
      const chunk = accepted(await link.request('read-download-chunk', download, read), 'The history could not be read.');
      const piece = Buffer.from(chunk.base64 ?? '', 'base64');
      if (piece.length === 0) throw new Error('The history could not be read.');
      pieces.push(piece);
      read += piece.length;
    }
  } finally {
    void link.request('discard-download', download).catch(() => {});
  }
  return Buffer.concat(pieces);
}

export const expandHome = (file: string): string => (file === '~' || file.startsWith('~/') ? path.join(homedir(), file.slice(2)) : path.resolve(file));

export interface HistoryAsked {
  readonly projectId: string;
  readonly settings: ActivitySettings;
}

/** The parts to write, every one the settings allow ticked at first; null when left. */
async function pickSections(dialogs: Dialogs, settings: ActivitySettings): Promise<ReadonlySet<HistorySection> | null> {
  const choices = HISTORY_SECTIONS.map(({ id, label, hint }): Choice => {
    const why = historyUnavailable(id, settings);
    return why === null ? { id, title: label, detail: hint } : { id, title: label, detail: why, disabled: true };
  });
  const open = choices.filter((choice) => !choice.disabled).map((choice) => choice.id);
  const chosen = await pickMany(dialogs, 'Download the history: what to write', choices, open);
  return chosen && new Set(HISTORY_SECTIONS.map((one) => one.id).filter((id) => chosen.has(id)));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day the calendar has: 31 February would be read as a day of March. */
const isDay = (day: string): boolean => DAY.test(day) && dayStart(day) !== undefined && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);

/** A day of the range, '' for an open end; null when left, or when it is no day. */
async function askDay(dialogs: Dialogs, title: string): Promise<string | null> {
  const typed = await dialogs.prompt({ title, label: 'A day as YYYY-MM-DD, or nothing', verb: 'set' });
  if (typed === null) return null;
  const day = typed.trim();
  if (day === '' || isDay(day)) return day;
  dialogs.notice('Write a day as YYYY-MM-DD.', 'error');
  return null;
}

/** "From … to", the two days; null when one was left, or they are the wrong way round. */
async function askRange(dialogs: Dialogs): Promise<Pick<HistoryChoice, 'from' | 'to'> | null> {
  const from = await askDay(dialogs, 'From');
  if (from === null) return null;
  const to = await askDay(dialogs, 'To');
  if (to === null) return null;
  if (!rangeReversed(from, to)) return { from, to };
  dialogs.notice('The first day is after the last.', 'error');
  return null;
}

async function pickPeriod(dialogs: Dialogs): Promise<Omit<HistoryChoice, 'ticked'> | null> {
  const picked = await dialogs.pick({ title: 'Download the history: which period?', choices: HISTORY_PERIODS.map(({ period, label }) => ({ id: period, title: label })), initial: 'all' });
  const period = HISTORY_PERIODS.find((one) => one.period === picked)?.period;
  if (period === undefined) return null;
  if (period !== 'range') return { period, from: '', to: '' };
  const days = await askRange(dialogs);
  return days && { period, ...days };
}

/** What the engine is asked to write, or null when the user leaves a question. */
async function askRequest(dialogs: Dialogs, settings: ActivitySettings) {
  const ticked = await pickSections(dialogs, settings);
  if (!ticked) return null;
  if (ticked.size === 0) {
    dialogs.notice('Tick at least one part of the history.', 'error');
    return null;
  }
  const when = await pickPeriod(dialogs);
  return when && requestOf({ ticked, ...when }, settings);
}

export async function downloadHistory({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, { projectId, settings }: HistoryAsked): Promise<void> {
  const request = await askRequest(dialogs, settings);
  if (!request) return;
  const made = accepted(await link.request('prepare-history-download', projectId, request), 'The history was not written.');
  const asked = await dialogs.prompt({ title: 'Save the history to', label: 'Path of the file', verb: 'save', initial: path.join('~', made.name) });
  if (!asked?.trim()) {
    void link.request('discard-download', made.download).catch(() => {});
    return;
  }
  const file = expandHome(asked.trim());
  await writeFile(file, await readWhole(link, made.download, made.size), { flag: 'wx' });
  dialogs.notice(`Saved ${file}`);
}
