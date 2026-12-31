// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue at 16:10": in the status bar, beside the offer of another CLI, when the usage of the session in front is full
// and the time it resets is known. Once chosen, the session goes on by itself at that time, also after a restart.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { useIpcEvent } from '../../state/useIpcEvent';
import { changing } from '../agent-profiles/agent-changes';

interface At {
  resetsAt: number | null;
  waitId: string | null;
}

const onChanged: typeof window.api.onUnattendedChanged = (callback) => window.api.onUnattendedChanged(callback);

const clockOf = (time: number): string => new Date(time).toTimeString().slice(0, 5);

function useContinueAt(sessionId: string): At {
  const [at, setAt] = useState<At>({ resetsAt: null, waitId: null });
  const read = useCallback((): void => {
    window.api
      .getContinueAt(sessionId)
      .then(setAt)
      .catch(() => {});
  }, [sessionId]);
  useEffect(read, [read]);
  useIpcEvent(onChanged, read);
  return at;
}

export function ContinueAt({ sessionId }: Readonly<{ sessionId: string }>): ReactElement | null {
  const { resetsAt, waitId } = useContinueAt(sessionId);
  if (resetsAt === null) return null;
  const text = waitId ? `Continues at ${clockOf(resetsAt)}. Cancel` : `Continue at ${clockOf(resetsAt)}`;
  const press = (): void => {
    void changing<object>(() => (waitId ? window.api.cancelSessionWait(waitId) : window.api.continueAtReset(sessionId)));
  };
  return (
    <button type="button" className="limit-offer-btn" title={text} onClick={press}>
      {text}
    </button>
  );
}
