// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

import { useScreenShown } from '@/layout/shown';
import { request, useCapability } from '@/store/connection';
import { useAppActive } from '@/terminal/app-active';

const MINUTE = 60_000;

/** The Overview works without it: the next minute tells again. */
function tell(projectId: string, inView: boolean): void {
  request('see-project', [projectId, inView]).catch(() => {});
}

/**
 * Tells the computer that the project's page is in view, on any of its tabs: when it comes there, each minute, and when it is
 * left or the app goes to the background. The Overview counts from the last visit, on any device. A computer older than that
 * is not asked. Null while there is no project to show.
 */
export function useProjectVisit(projectId: string | null): void {
  const canTell = useCapability('see-project');
  const shown = useScreenShown();
  const awake = useAppActive();
  const seen = canTell && shown && awake ? projectId : null;
  useEffect(() => {
    if (seen === null) return undefined;
    tell(seen, true);
    const timer = setInterval(() => tell(seen, true), MINUTE);
    return () => {
      clearInterval(timer);
      tell(seen, false);
    };
  }, [seen]);
}
