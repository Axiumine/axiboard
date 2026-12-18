// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "While you were away" report of a tab the user opens: the one the state had at the first load, kept as it was, while the
// factory is told at once (and at every change) that the user is looking, so no report ever appears while they watch.
import { useEffect, useRef } from 'react';
import type { FactoryReport } from '../../../common/factory/types';
import { factoryApi } from './api';
import { useTabState } from './tab-state';

/** Tell the engine the user looked; an engine that says no or cannot be reached changes nothing for the person. */
function markSeen(projectId: string): void {
  Promise.resolve().then(() => factoryApi().factoryAction(projectId, { op: 'seen' })).catch(() => undefined);
}

/**
 * The report to show, and the way to hide it. It is taken from the first state of the tab and kept across redraws of the page
 * (its root is made again, the snapshot is not). A state that carries a report (the first one, or one that came while the
 * user watched) is marked seen; the engine then sends the state again without it, so this stops there.
 */
export function useReportSnapshot(projectId: string, report: FactoryReport | undefined): { report: FactoryReport | null; hide: () => void } {
  const [kept, setKept] = useTabState<FactoryReport | null>(projectId, 'report', null);
  const taken = useRef(false);
  useEffect(() => {
    if (!taken.current) {
      taken.current = true;
      if (report) setKept(report);
    }
    if (report) markSeen(projectId);
  }, [projectId, report, setKept]);
  return { report: kept, hide: () => setKept(null) };
}
