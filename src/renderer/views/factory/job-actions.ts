// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way the Factory tab asks the engine to do something to a job: busy while it
// waits, and the engine's error when it says no.
import { useCallback, useState } from 'react';
import type { FactoryActionRequest } from '../../../common/ipc/factory-api';
import type { HumanAction } from '../../../common/factory/types';
import { factoryApi } from './api';

export interface FactoryActions {
  readonly busy: boolean;
  readonly error: string | null;
  /** Sends the request; true when the engine took it. */
  readonly run: (request: FactoryActionRequest) => Promise<boolean>;
  /** Sends what the user does to a job. */
  readonly runJob: (jobId: string, action: HumanAction) => Promise<boolean>;
}

async function ask(projectId: string, request: FactoryActionRequest): Promise<string | null> {
  try {
    const answer = await factoryApi().factoryAction(projectId, request);
    return 'error' in answer ? answer.error : null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function useFactoryActions(projectId: string): FactoryActions {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (request: FactoryActionRequest): Promise<boolean> => {
      setBusy(true);
      setError(null);
      const failed = await ask(projectId, request);
      setBusy(false);
      setError(failed);
      return failed === null;
    },
    [projectId],
  );
  const runJob = useCallback((jobId: string, action: HumanAction) => run({ op: 'job', jobId, action }), [run]);
  return { busy, error, run, runJob };
}
