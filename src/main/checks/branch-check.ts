// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Has a worker read a branch, and stops it when it takes too long.
import { Worker } from 'node:worker_threads';
import { worker } from '../app-paths';
import { fieldsOf, isRecord } from '../../common/unknown-values';
import { NO_BASE, type BranchRead } from './branch-read';

const WITHIN_MS = 60_000;
/** A repository with no main branch is not read again for this long: it would only fail the same way. */
const REMEMBERED_MS = 10 * 60_000;

const isBranchRead = (value: unknown): value is BranchRead => isRecord(value) && typeof value.root === 'string' && isRecord(value.report) && Array.isArray(value.changes);

export type CheckBranch = (folder: string) => Promise<BranchRead>;

export function createBranchCheck(start: (folder: string) => Worker = (folder) => new Worker(worker('branch-check'), { workerData: { folder } }), withinMs = WITHIN_MS): CheckBranch {
  const failed = new Map<string, number>();
  const read: CheckBranch = (folder) =>
    new Promise((resolve, reject) => {
      const reader = start(folder);
      const end = (settle: () => void): void => {
        clearTimeout(timer);
        void reader.terminate();
        settle();
      };
      const timer = setTimeout(() => end(() => reject(new Error('Reading the branch took too long.'))), withinMs);
      reader.once('message', (message: unknown) => {
        const { read, error } = fieldsOf(message);
        end(() => (isBranchRead(read) ? resolve(read) : reject(new Error(String(error)))));
      });
      reader.once('error', (error: unknown) => end(() => reject(error instanceof Error ? error : new Error(String(error)))));
      reader.once('exit', () => end(() => reject(new Error('The branch could not be read.'))));
    });
  return async (folder) => {
    if (Date.now() - (failed.get(folder) ?? -REMEMBERED_MS) < REMEMBERED_MS) throw new Error(NO_BASE);
    try {
      return await read(folder);
    } catch (err) {
      if (err instanceof Error && err.message === NO_BASE) failed.set(folder, Date.now());
      throw err;
    }
  };
}
