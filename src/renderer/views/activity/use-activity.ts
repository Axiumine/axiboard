// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's overview for the tab: loaded when it shows, and read again, quietly, when the period changes and each time
// the main process says more of the past was read. What was shown stays on screen until the new answer comes.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActivityOverview } from '../../../../shared/src/activity-types';
import { useIpcEvent } from '../../state/useIpcEvent';
import { NOT_HERE, activityApi, answerError, errorText, isAnswer } from './api';
import { sinceOf } from './period';
import type { Period } from './period';

/** The pause that gathers the events of a read that goes on into one new read. */
export const SETTLE_MS = 400;

export interface ActivityLoad {
  /** The last overview read, or null before the first. */
  overview: ActivityOverview | null;
  /** Why the last read failed, or null. */
  error: string | null;
  /** The overview on screen is for another period than the one asked: its answer is on its way. */
  refreshing: boolean;
  /** Goes up each time a read was asked again by an event, for what shows the same data (the timelines). */
  round: number;
  retry: () => void;
}

interface Loaded {
  overview: ActivityOverview | null;
  error: string | null;
  period: Period;
}

/** `isShown` says whether the tab is in the page: what changes while it is not is read when it is drawn again. */
export function useActivity(projectId: string, period: Period, isShown: () => boolean): ActivityLoad {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [round, setRound] = useState(0);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const api = activityApi();

  useEffect(() => {
    let live = true;
    const done = (next: { overview?: ActivityOverview; error: string | null }): void => {
      if (live) setLoaded((before) => ({ overview: next.overview ?? before?.overview ?? null, error: next.error, period }));
    };
    if (typeof api?.getActivity !== 'function') {
      done({ error: NOT_HERE });
      return undefined;
    }
    const since = sinceOf(period);
    api.getActivity(projectId, since === undefined ? undefined : { since }).then(
      (answer) => {
        done(isAnswer(answer) ? { overview: answer, error: null } : { error: answerError(answer) });
      },
      (cause: unknown) => done({ error: errorText(cause) }),
    );
    return () => {
      live = false;
    };
  }, [api, projectId, period, round]);

  useIpcEvent(api?.onActivityChanged, (changed) => {
    if (settle.current !== null || (changed !== null && changed !== projectId) || !isShown()) return;
    settle.current = setTimeout(() => {
      settle.current = null;
      setRound((before) => before + 1);
    }, SETTLE_MS);
  });
  useEffect(
    () => () => {
      if (settle.current !== null) clearTimeout(settle.current);
    },
    [],
  );

  const retry = useCallback(() => {
    setLoaded((before) => (before?.overview ? { ...before, error: null } : null));
    setRound((before) => before + 1);
  }, []);
  return { overview: loaded?.overview ?? null, error: loaded?.error ?? null, refreshing: loaded !== null && loaded.period !== period, round, retry };
}
