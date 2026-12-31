// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactNode } from 'react';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { useHinge, isDuoModel } from '@/layout/hinge';
import { WORKSPACE_MIN } from '@/layout/sidebar';
import { useWindowWidth } from '@/layout/size';
import { cliLabel, sessionTitle } from '@/sessions/model';
import { ON_COMPUTER } from '@/shell/words';
import { useOpenSessions } from './useOpenSessions';

/**
 * Whether two sessions fit side by side here: across a Surface Duo's two screens, or in the workspace of a tablet wide
 * enough for two. A computer has the split instead (SplitView).
 */
export function useFitsBeside(): boolean {
  const hinge = useHinge();
  const width = useWindowWidth();
  if (ON_COMPUTER || !hinge) return false;
  return isDuoModel() || width - hinge.x - hinge.width >= 2 * WORKSPACE_MIN;
}

/** "Open beside" in a session's menu, and the sheet that asks which open session goes on the other side. */
export function useBeside(sessionId: string, open: (other: string) => void): { options: SheetOption[]; sheet: ReactNode } {
  const fits = useFitsBeside();
  const others = useOpenSessions().filter((session) => session.sessionId !== sessionId);
  const [asking, setAsking] = useState(false);
  const options: SheetOption[] = fits && others.length ? [{ label: 'Open beside…', hint: 'two sessions, one a side', onPress: () => setAsking(true) }] : [];
  const sheet = asking ? <Sheet visible title="Open beside" options={others.map((session) => ({ label: sessionTitle(session), hint: cliLabel(session), onPress: () => open(session.sessionId) }))} onClose={() => setAsking(false)} /> : null;
  return { options, sheet };
}
