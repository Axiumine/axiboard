// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's factory state for a view: loaded when it shows, and read again each time the engine says it changed.
import { useCallback, useEffect, useState } from 'react';
import type { FactoryState } from '../../../common/factory/types';
import type { FactoryApi } from '../../../common/ipc/factory-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { errorMessage } from './use-request';

export interface FactoryLoad {
  /** The state, or null while it loads or when it could not be read. */
  state: FactoryState | null;
  /** Why it could not be read, or null. */
  error: string | null;
  /** Read it again from the start, with the loading note. */
  retry: () => void;
}

type Loaded = { state: FactoryState; error: null } | { state: null; error: string };

/** The part of window.api that is there: an old test page has none of it. */
const factoryPart = (): Partial<FactoryApi> | undefined => window.api;

/** What an answer says; a page whose window.api answers nothing (a test's) has no state. */
function loadedOf(answer: FactoryState | { error: string } | null | undefined): Loaded {
  if (answer === null || answer === undefined) return { state: null, error: 'The factory did not answer.' };
  return 'error' in answer ? { state: null, error: answer.error } : { state: answer, error: null };
}

export function useFactoryState(projectId: string): FactoryLoad {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [round, setRound] = useState(0);
  const api = factoryPart();

  useEffect(() => {
    let live = true;
    const done = (next: Loaded): void => {
      if (live) setLoaded(next);
    };
    if (typeof api?.getFactoryState !== 'function') {
      done({ state: null, error: 'The factory is not available here.' });
      return undefined;
    }
    api.getFactoryState(projectId).then(
      (answer) => done(loadedOf(answer)),
      (cause: unknown) => done({ state: null, error: errorMessage(cause) }),
    );
    return () => {
      live = false;
    };
  }, [api, projectId, round]);

  useIpcEvent(api?.onFactoryChanged, (changed) => {
    if (changed === projectId) setRound((before) => before + 1);
  });
  const retry = useCallback(() => {
    setLoaded(null);
    setRound((before) => before + 1);
  }, []);
  return { state: loaded?.state ?? null, error: loaded?.error ?? null, retry };
}
