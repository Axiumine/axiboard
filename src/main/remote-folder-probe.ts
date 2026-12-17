// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A folder that a phone chose, asked on libuv's threads before the main thread
// lists it. A folder on a network drive that is gone, on a disk that has gone
// to sleep, or one macOS asks the user about, makes the call that reads it
// wait, and a call made on the main thread freezes the whole app meanwhile.
// Here the wait is on a thread of the pool, for a few seconds at most; what the
// folder answers by then (or later, for the next request) is in the system's
// cache when the main thread lists it, which is then quick. Like
// remote-listed-files.ts, for the folders of the picker.

import fs from 'fs';
import path from 'path';

/** How long a folder has to answer before the phone is told it does not (the phone gives up on a request after 20 seconds). */
const FOLDER_TIMEOUT_MS = 5000;

// The folders being asked. One that does not answer holds a thread of Node's few until the system
// gives up on it: it is not asked again meanwhile, and the next request waits on the same answer.
const asking = new Map<string, Promise<void>>();

/**
 * Read the folder, and stat what its links lead to (a listing follows them), off the main thread.
 * It fails with the listing's own errors later, in words the phone knows: here a failure is an answer.
 */
async function wake(folder: string): Promise<void> {
  const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => [] as fs.Dirent[]);
  await Promise.all(entries.filter((entry) => entry.isSymbolicLink()).map((entry) => fs.promises.stat(path.join(folder, entry.name)).catch(() => null)));
}

/** Whether the folder answers, or fails, within the time limit: false only when it does not answer at all. */
export function folderAnswers(dir: string, timeoutMs: number = FOLDER_TIMEOUT_MS): Promise<boolean> {
  const folder = path.resolve(dir);
  let answer = asking.get(folder);
  if (!answer) {
    answer = wake(folder).finally(() => asking.delete(folder));
    asking.set(folder, answer);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    void answer.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}
