// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the interface keeps in a JSON file of the data folder: read once, written after a short pause and when the program
// ends (flush). A file that cannot be read, or is broken, counts as empty: it never stops the start. preferences.ts and
// drafts.ts are made of it.
import fs from 'node:fs';
import path from 'node:path';
import { createStore, type Store } from './store';

/** How long after the last change the file is written. */
const SAVE_MS = 500;

export type Kept = Readonly<Record<string, unknown>>;

export interface KeptFile extends Store<Kept> {
  /** Writes now what waits to be written. */
  readonly flush: () => void;
}

const isRecord = (value: unknown): value is Kept => typeof value === 'object' && value !== null && !Array.isArray(value);

function readRecord(file: string): Kept {
  try {
    const stored: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isRecord(stored) ? stored : {};
  } catch {
    return {};
  }
}

/** In one step, so that a crash leaves the old file or the new one; for its owner alone, as it may hold what was typed. */
function writeRecord(file: string, record: Kept): boolean {
  const temp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, file);
    return true;
  } catch {
    // A full or read-only disk: it stays in memory, and the next change or the end tries again.
    return false;
  }
}

/** With no file it is kept in memory alone, as in a test; without `writes`, the file is read and left as it is. */
export function createKeptFile(file: string | null, pause = SAVE_MS, writes = true): KeptFile {
  const store = createStore<Kept>(file === null ? {} : readRecord(file));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  const flush = (): void => {
    clearTimeout(timer);
    if (waiting && writes && file !== null) waiting = !writeRecord(file, store.get());
  };
  store.subscribe(() => {
    waiting = true;
    clearTimeout(timer);
    timer = setTimeout(flush, pause);
    // It never keeps the program running by itself: the end flushes.
    timer.unref();
  });
  return { ...store, flush };
}
