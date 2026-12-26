// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The download of the history: asks the main process for the file (which asks the user where to put it) and tells where it went.
// A canceled save goes back to the form; a failure is kept to be shown.
import { useState } from 'react';
import type { ActivitySettings } from '../../../../shared/src/activity-types';
import { activityApi, answerError, errorText } from './api';
import { rangeReversed, requestOf, sectionsOf } from './history-request';
import type { HistoryChoice } from './history-request';

export type Phase = { name: 'form' } | { name: 'running' } | { name: 'done'; saved: string };

export interface HistoryDownload {
  phase: Phase;
  error: string | null;
  setError: (error: string | null) => void;
  /** Something is ticked, the days are the right way round and no download is under way. */
  ready: boolean;
  download: () => Promise<void>;
}

export function useHistoryDownload(projectId: string, choice: HistoryChoice, settings: ActivitySettings | null): HistoryDownload {
  const [phase, setPhase] = useState<Phase>({ name: 'form' });
  const [error, setError] = useState<string | null>(null);
  const ready = phase.name === 'form' && sectionsOf(choice, settings).length > 0 && !(choice.period === 'range' && rangeReversed(choice.from, choice.to));
  const download = async (): Promise<void> => {
    if (!ready) return;
    setPhase({ name: 'running' });
    setError(null);
    let next: Phase = { name: 'form' };
    try {
      const api = activityApi();
      const answer = typeof api?.downloadHistory === 'function' ? await api.downloadHistory(projectId, requestOf(choice, settings)) : { error: 'The history is not available here.' };
      if ('saved' in answer) next = { name: 'done', saved: answer.saved };
      else if (!('canceled' in answer)) setError(answerError(answer));
    } catch (cause) {
      setError(errorText(cause));
    }
    setPhase(next);
  };
  return { phase, error, setError, ready, download };
}
