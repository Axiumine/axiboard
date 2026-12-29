// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history": which parts, and where the file is written.
import { sinceOf, type ActivityPeriod } from '@axiboard/shared/activity-rows';
import { HISTORY_SECTIONS, historyUnavailable } from '@axiboard/shared/activity-text';
import type { ActivitySettings } from '@axiboard/shared/activity-types';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { accepted } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import type { Link } from '../../link/link';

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
  readonly period: ActivityPeriod;
}

/** The parts the settings allow, one of them left out or all of them taken. */
async function pickSections({ dialogs }: Pick<Shell, 'dialogs'>, settings: ActivitySettings) {
  const open = HISTORY_SECTIONS.filter((one) => historyUnavailable(one.id, settings) === null);
  const choices = [{ id: 'all', title: 'All the parts' }, ...open.map((one) => ({ id: one.id as string, title: one.label, detail: one.hint }))];
  const picked = await dialogs.pick({ title: 'Download the history: which part?', choices });
  if (picked === null) return null;
  return picked === 'all' ? open.map((one) => one.id) : open.filter((one) => one.id === picked).map((one) => one.id);
}

export async function downloadHistory({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, { projectId, settings, period }: HistoryAsked): Promise<void> {
  const sections = await pickSections({ dialogs }, settings);
  if (!sections) return;
  const since = sinceOf(period, Date.now());
  const made = accepted(await link.request('prepare-history-download', projectId, { sections, ...(since ? { since } : {}) }), 'The history was not written.');
  if (!made.ok) throw new Error(made.error);
  const asked = await dialogs.prompt({ title: 'Save the history to', initial: path.join('~', made.name) });
  if (!asked?.trim()) {
    void link.request('discard-download', made.download).catch(() => {});
    return;
  }
  const file = expandHome(asked.trim());
  await writeFile(file, await readWhole(link, made.download, made.size), { flag: 'wx' });
  dialogs.notice(`Saved ${file}`);
}
