// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which running sessions share a file with another one: read when a session's row comes on screen, then when something
// may have changed it (a file written, a turn or a session that ended), never on a timer.
import type { FileConflict } from '../../../common/ipc/agents-checks-api';
import { ObservableValue } from '../../state/observable';

/** Events that come together are read once. */
const AFTER_MS = 2000;

export const fileConflicts = new ObservableValue<Readonly<Record<string, FileConflict[]>>>({});

let watchers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The api the events are heard from: the preload's listeners are not taken away, so they are set once. */
let heard: unknown;

async function read(): Promise<void> {
  try {
    const found = await window.api.getFileConflicts();
    // A new object only when something changed, so that the rows are not drawn again for nothing.
    if (!('error' in found) && JSON.stringify(found) !== JSON.stringify(fileConflicts.get())) fileConflicts.set(found);
  } catch {
    // The next reading says it.
  }
}

function soon(): void {
  if (!watchers || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    void read();
  }, AFTER_MS);
}

function listen(): void {
  if (heard === window.api) return;
  heard = window.api;
  window.api.onActivityChanged(soon);
  window.api.onProcessExited(soon);
  window.api.onCliBusyState((_sessionId, busy) => {
    if (!busy) soon();
  });
}

/** Reads while at least one caller watches; answers how to stop. */
export function watchFileConflicts(): () => void {
  watchers += 1;
  if (watchers === 1) {
    listen();
    void read();
  }
  return () => {
    watchers -= 1;
    if (watchers) return;
    clearTimeout(timer);
    timer = undefined;
  };
}
