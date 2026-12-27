// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Later" in a session's menu, with the desktop's choices: set it aside until a date, change the date, bring it back now.
import { useState } from 'react';

import type { SheetOption } from '@/components/Sheet';
import { setLater, useSessionsLater } from '@/session-extras/later';
import type { Session } from '@/sessions/model';
import { snoozeWakeDescription } from '@axiboard/shared/snooze';
import { LaterDialog, type LaterTarget } from './LaterDialog';

export function useLaterExtra(session: Session | null, running: boolean) {
  const { isOn, bySession } = useSessionsLater();
  const [target, setTarget] = useState<LaterTarget | null>(null);
  const options: SheetOption[] = [];
  if (session && isOn && session.type !== 'terminal' && !session.archived) {
    const before = bySession[session.sessionId];
    const open = () => setTarget({ session, running, before });
    if (before) {
      options.push({
        label: 'Bring back now',
        hint: `set aside until ${snoozeWakeDescription(before.until)}`,
        onPress: () => {
          void setLater(session.sessionId, null);
        },
      });
      options.push({ label: 'Change when it comes back…', onPress: open });
    } else {
      options.push({ label: 'Later…', onPress: open });
    }
  }
  return { options, dialog: target ? <LaterDialog target={target} onClose={() => setTarget(null)} /> : null };
}
