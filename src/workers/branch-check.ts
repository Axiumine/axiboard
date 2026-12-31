// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads one branch (main/checks/branch-read.ts) off the main thread and posts what it found, or why it could not.
import * as threads from 'worker_threads';
import { fieldsOf, messageOf } from '../common/unknown-values';
import { readBranch } from '../main/checks/branch-read';

if (!threads.parentPort) throw new Error('branch-check must run in a worker thread');
const port = threads.parentPort;

try {
  const { folder } = fieldsOf(Reflect.get(threads, 'workerData'));
  if (typeof folder !== 'string') throw new Error('No folder to read.');
  port.postMessage({ read: readBranch(folder) });
} catch (err) {
  port.postMessage({ error: messageOf(err) });
}
