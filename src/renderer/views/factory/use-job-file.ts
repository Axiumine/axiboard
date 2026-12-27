// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a file of a job, as readFactoryJobFile answers it.
import { useEffect, useState } from 'react';
import { errorMessage } from './use-request';
import { factoryApi } from './api';

export type FileAnswer = { names: string[]; text: string | null } | { error: string };

/** What readFactoryJobFile answered for `name` ('' asks for the names); null while it is on its way. */
export function useJobFile(projectId: string, jobId: string, name: string | null, stamp: string): FileAnswer | null {
  const [got, setGot] = useState<{ name: string | null; answer: FileAnswer } | null>(null);
  useEffect(() => {
    if (name === null) return undefined;
    let live = true;
    const done = (answer: FileAnswer): void => {
      if (live) setGot({ name, answer });
    };
    factoryApi()
      .readFactoryJobFile(projectId, jobId, name)
      .then(done, (error: unknown) => done({ error: errorMessage(error) }));
    return () => {
      live = false;
    };
  }, [projectId, jobId, name, stamp]);
  return got !== null && got.name === name ? got.answer : null;
}
