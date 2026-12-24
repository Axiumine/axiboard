// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The signal the user asked to see from another place (a widget of the Overview): the Activity tab opens with its search on
// the actions the signal was counted from, over the period it was counted in, and takes the search into sight once.
import { useEffect } from 'react';
import type { ActivitySignal } from '../../../../shared/src/activity-types';
import { forgetTabState, keepTabState } from '../factory/tab-state';
import { filterOfSignal } from './filter';

const wanted = new Set<string>();

/** Ask the Activity tab of a project, before it is drawn, to show a signal of the last 30 days, the period it opens with. */
export function wantSignal(projectId: string, signal: Pick<ActivitySignal, 'kind' | 'subject'>): void {
  forgetTabState(projectId, 'period');
  keepTabState(projectId, 'filter', filterOfSignal(signal));
  wanted.add(projectId);
}

/**
 * Take the search into sight when it was asked for: at once, and again when its actions are read, as only then is there
 * room under it to bring it to the top.
 */
export function useWantedSearch(projectId: string, isRead: boolean): void {
  useEffect(() => {
    if (!wanted.has(projectId)) return;
    document.getElementById('ac-search')?.scrollIntoView({ block: 'start' });
    if (isRead) wanted.delete(projectId);
  }, [projectId, isRead]);
}
