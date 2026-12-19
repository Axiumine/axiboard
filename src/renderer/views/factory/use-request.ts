// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One request to the engine from a button or a dialog: while it runs the caller is busy, and when it
// fails (an answer with an error, or a call that throws) the caller shows the text.
import { useCallback, useState } from 'react';

/** The text of whatever a call threw. */
export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export interface FactoryRequest {
  /** The last failure, or null. */
  error: string | null;
  /** A request is on its way. */
  busy: boolean;
  /** Run a request; true when the engine took it. */
  run: (request: () => Promise<object>) => Promise<boolean>;
}

export function useFactoryRequest(): FactoryRequest {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (request: () => Promise<object>): Promise<boolean> => {
    setBusy(true);
    let failure: string | null;
    try {
      const answer = await request();
      failure = 'error' in answer ? String(answer.error) : null;
    } catch (cause) {
      failure = errorMessage(cause);
    }
    setBusy(false);
    setError(failure);
    return failure === null;
  }, []);
  return { error, busy, run };
}
