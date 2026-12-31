// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Has a worker read a branch, and stops it when it takes too long.
import { Worker } from 'node:worker_threads';
import { worker } from '../app-paths';
import { fieldsOf, isRecord } from '../../common/unknown-values';
import type { BranchRead } from './branch-read';

const WITHIN_MS = 60_000;

const isBranchRead = (value: unknown): value is BranchRead => isRecord(value) && typeof value.root === 'string' && isRecord(value.report) && Array.isArray(value.changes);

export type CheckBranch = (folder: string) => Promise<BranchRead>;

export function createBranchCheck(start: (folder: string) => Worker = (folder) => new Worker(worker('branch-check'), { workerData: { folder } }), withinMs = WITHIN_MS): CheckBranch {
  return (folder) =>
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
}
