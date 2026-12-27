// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Marks the writes the user makes from the app, so that the warning about a
// project's agent setup (service.ts) stays quiet for them. The watch reads the
// files before a write and again after it; whatever it does, the write goes on.
import path from 'path';
import { fieldsOf, isList, messageOf } from '../../common/unknown-values';

/** Reads what the written files may change, and gives back what reads it again. */
export type WriteWatch = (files: readonly string[]) => () => void;

let watching: WriteWatch | null = null;

export function setOwnWriteWatch(watch: WriteWatch | null): void {
  watching = watch;
}

const failed = (err: unknown): void => {
  console.warn(`[agent-setup] a write of the app was not followed: ${messageOf(err)}`);
};

/** Looks at the files before a write; returns the look after it. */
function begin(files: readonly string[]): () => void {
  try {
    const after = watching?.(files);
    return () => {
      try {
        after?.();
      } catch (err) {
        failed(err);
      }
    };
  } catch (err) {
    failed(err);
    return () => undefined;
  }
}

export function ownWrite<T>(files: readonly string[], write: () => T): T {
  const after = begin(files);
  try {
    return write();
  } finally {
    after();
  }
}

export async function ownWriteAsync<T>(files: readonly string[], write: () => Promise<T>): Promise<T> {
  const after = begin(files);
  try {
    return await write();
  } finally {
    after();
  }
}

/** The files a replace across `root` was asked to change (project-search.ts). */
export function listedFiles(root: string, targets: unknown): string[] {
  if (!isList(targets)) return [];
  return targets.flatMap((target) => {
    const { path: file } = fieldsOf(target);
    return typeof file === 'string' ? [path.resolve(root, file)] : [];
  });
}
