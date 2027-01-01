// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview from anywhere, as the desktop's shortcut: to the page, or, on it, to the session in front. And
// what the cards hold of a session follows its end, whatever view is on screen.
import { useContext } from 'react';
import { useCommands } from '../../ui/command-registry';
import { titleOf } from '../../ui/commands';
import type { FrontProps } from '../../ui/contract';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { PreferencesContext, type Preferences } from '../../ui/preferences';
import { releaseEnded, shownSession } from './memory';

function useEndedSessions(preferences: Preferences): void {
  useEngineEvent(({ event, args }) => {
    const [sessionId, code, signal, stopped] = args;
    if (event !== 'process-exited' || typeof sessionId !== 'string') return;
    releaseEnded(preferences, sessionId, { exitCode: typeof code === 'number' ? code : null, signal, userStopped: stopped === true });
  });
}

export function OverviewFront({ target }: Pick<FrontProps, 'target'>): null {
  const { navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  useEndedSessions(preferences);
  const run = (): void => {
    const sessionId = shownSession(preferences);
    // The page opens on the session that was in front, as on the desktop.
    if (sessionId) navigation.open('terminal.live', { sessionId });
    else navigation.open('session-overview.all', target.sessionId ? { sessionId: target.sessionId } : {});
  };
  useCommands([{ id: 'session-overview', label: titleOf('session-overview'), group: 'Shell', run }]);
  return null;
}
