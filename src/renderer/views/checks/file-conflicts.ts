// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which running sessions share a file with another one: read every so often while a session's row is on screen.
import type { FileConflict } from '../../../common/ipc/agents-checks-api';
import { ObservableValue } from '../../state/observable';

const EVERY_MS = 20_000;

export const fileConflicts = new ObservableValue<Readonly<Record<string, FileConflict[]>>>({});

let watchers = 0;
let timer: ReturnType<typeof setInterval> | undefined;

async function read(): Promise<void> {
  try {
    const found = await window.api.getFileConflicts();
    // A new object only when something changed, so that the rows are not drawn again for nothing.
    if (!('error' in found) && JSON.stringify(found) !== JSON.stringify(fileConflicts.get())) fileConflicts.set(found);
  } catch {
    // The next reading says it.
  }
}

/** Reads while at least one caller watches; answers how to stop. */
export function watchFileConflicts(): () => void {
  watchers += 1;
  if (watchers === 1) {
    void read();
    timer = setInterval(() => void read(), EVERY_MS);
  }
  return () => {
    watchers -= 1;
    if (!watchers) clearInterval(timer);
  };
}
