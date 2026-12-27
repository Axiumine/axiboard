// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a session set aside comes back, on its row and its card; the tooltip
// gives the reason too.
import type { ReactElement } from 'react';
import { snoozeWakeDescription } from '../../../shared/src/snooze';
import { useLater } from '../state/session-later';
import { Icon } from './Icon';
import { PICONS } from './icons';

export function LaterMark({ sessionId }: Readonly<{ sessionId: string | (() => string) }>): ReactElement | null {
  const later = useLater(sessionId);
  if (!later) return null;
  const when = snoozeWakeDescription(later.until);
  return (
    <span className="later-mark" title={[`Set aside until ${when}`, later.note].filter(Boolean).join(' · ')}>
      <Icon svg={PICONS.clock(10)} />
      {when}
    </span>
  );
}
