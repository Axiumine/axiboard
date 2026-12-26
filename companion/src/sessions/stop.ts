// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { request, useConnection } from '@/store/connection';
import { sessionState, sessionTitle, type LiveState, type Session } from './model';

/**
 * Whether a row has its own Stop: a terminal that runs. A terminal has no
 * Archive, so Stop is there instead, as on the desktop; a session's Stop is in
 * its menu.
 */
export function stopsFromRow(session: Pick<Session, 'type'>, live: LiveState | undefined): boolean {
  return session.type === 'terminal' && sessionState(live) !== 'idle';
}

/** Stop one session, asked first. */
export function askToStopOne(session: Session) {
  Alert.alert('Stop this session?', sessionTitle(session), [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Stop',
      style: 'destructive',
      onPress: () => {
        request('stop-session', [session.sessionId])
          .then(() => useConnection.getState().refreshLive())
          .catch((err: Error) => Alert.alert('That did not work', err.message));
      },
    },
  ]);
}
