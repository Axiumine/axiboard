// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { request } from '@/store/connection';
import type { FitWatch } from './fit-watch';

// Draws a terminal again. A program that fills the screen draws it whole only when its terminal changes size: so the
// terminal starts from a replay, then is a column wider for a moment and as it was again. A shell gets the replay
// alone: at each size it would print its prompt once more.

/** The sizes the computer takes from a phone, but for the column more. */
const MOST_COLUMNS = 499;
const LEAST_COLUMNS = 20;
/** How long the terminal keeps the column more: the program has to see it. */
const WIDER = 80;

export interface RefreshedTerminal {
  /** The session's id, as it is when it is asked. */
  id: () => string;
  /** The terminal's size, as the computer last said it. */
  size: () => { cols: number; rows: number };
  /** A shell with no program of its own in it. */
  plain: () => boolean;
  /** Is it at this device's size ("Fit to phone")? */
  fitted: () => boolean;
  fit: Pick<FitWatch, 'ask'>;
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export async function refreshTerminal({ id, size, plain, fitted, fit }: RefreshedTerminal): Promise<void> {
  await request('attach-terminal', [id()]);
  const { cols, rows } = size();
  if (plain() || cols < LEAST_COLUMNS || cols > MOST_COLUMNS || !rows) return;
  if (fitted()) {
    fit.ask(id(), cols + 1, rows);
    await wait(WIDER);
    if (fitted()) fit.ask(id(), cols, rows);
    return;
  }
  await request('fit-terminal', [id(), cols + 1, rows]);
  await wait(WIDER);
  // Fitted meanwhile: that asks for a size of its own.
  if (!fitted()) await request('unfit-terminal', [id()]);
}
