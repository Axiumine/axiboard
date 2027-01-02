// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// From a session to the ones it comes from and the ones it started, and to the messages of its squad, in its menu.
import { router } from 'expo-router';
import { useState } from 'react';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { useOpenSession } from '@/projects/open-session';
import { useSessionLinks } from '@/session-extras/links';
import { launcherOf, previousOf, shortTitle, startedBy } from '@/sessions/launches';
import type { Session } from '@/sessions/model';
import { useLaunchIndex } from '@/sessions/useLaunchIndex';
import { useCapability } from '@/store/connection';

export function useLaunchesExtra(session: Session | null) {
  const byId = useLaunchIndex();
  const links = useSessionLinks(!!session);
  const openSession = useOpenSession();
  const canReadMessages = useCapability('read-squad-messages');
  // Kept apart from the menu, which closes as the list opens.
  const [listed, setListed] = useState<readonly Session[] | null>(null);

  const options: SheetOption[] = [];
  const opens = (label: string, other: Session | null) => {
    if (other) options.push({ label, hint: shortTitle(other), onPress: () => openSession(other.sessionId) });
  };
  if (session) {
    opens('Open previous session', previousOf(session, links, byId));
    opens('Open launching session', launcherOf(session, byId));
    const started = startedBy(session, byId);
    if (started.length) options.push({ label: 'Launched sessions…', hint: String(started.length), onPress: () => setListed(started) });
    // Only a session of a squad has a name in it. Those of an app outside Axiboard have no messages.
    if (canReadMessages && session.squadName && !session.launchedFrom) options.push({ label: 'Squad messages', onPress: () => router.push({ pathname: '/squad-messages', params: { sessionId: session.sessionId } }) });
  }

  const dialog = listed ? <Sheet visible title="Launched sessions" onClose={() => setListed(null)} options={listed.map((one) => ({ label: shortTitle(one), hint: one.squadName || undefined, onPress: () => openSession(one.sessionId) }))} /> : null;
  return { options, dialog };
}
