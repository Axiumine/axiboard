// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview from anywhere, as the desktop's shortcut: to the page, or, on it, to the session in front. And
// what the cards hold of a session follows its end, whatever view is on screen; so do the keys typed while a session
// asked from the cards is on its way (holding.ts).
import { useRenderer } from '@opentui/react';
import { useContext, useEffect, useRef } from 'react';
import { useCommands } from '../../ui/command-registry';
import { titleOf } from '../../ui/commands';
import type { FrontProps } from '../../ui/contract';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { PREFIX } from '../../ui/prefix';
import { PreferencesContext, usePreference, type Preferences } from '../../ui/preferences';
import { Holder, holdWith } from './holding';
import { awaitNoLonger, pageIsAside, pageOnScreen, releaseEnded, shownSession } from './memory';

function useEndedSessions(preferences: Preferences): void {
  useEngineEvent(({ event, args }) => {
    const [sessionId, code, signal, stopped] = args;
    if (event !== 'process-exited' || typeof sessionId !== 'string') return;
    releaseEnded(preferences, sessionId, { exitCode: typeof code === 'number' ? code : null, signal, userStopped: stopped === true });
  });
}

/** `stays` says whether a session asked for now goes to a page of cards. */
function useHeldKeys(preferences: Preferences, stays: () => boolean): void {
  const renderer = useRenderer();
  const { link, dialogs, keysFree } = useShell();
  const [prefix] = usePreference(PREFIX);
  const latest = useRef({ stays, keysFree, prefix });
  latest.current = { stays, keysFree, prefix };
  useEffect(() => {
    const holder = new Holder({
      input: renderer.keyInput,
      stays: () => latest.current.stays(),
      away: () => pageIsAside(preferences) || !latest.current.stays(),
      free: () => latest.current.keysFree,
      prefix: () => latest.current.prefix,
      say: (text) => dialogs.notice(text, 'error'),
      forget: (sessionId) => awaitNoLonger(preferences, sessionId),
    });
    return holdWith(link, holder);
  }, [renderer, link, dialogs, preferences]);
}

export function OverviewFront({ target }: Pick<FrontProps, 'target'>): null {
  const { navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  useEndedSessions(preferences);
  // Asked on a page, or in a form that goes back to one.
  useHeldKeys(preferences, () => pageOnScreen(preferences) !== undefined || target.focusOn?.['stay'] !== undefined);
  const run = (): void => {
    const sessionId = shownSession(preferences);
    // The page opens on the session that was in front, as on the desktop.
    if (sessionId) navigation.open('terminal.live', { sessionId });
    else navigation.open('session-overview.all', target.sessionId ? { sessionId: target.sessionId } : {});
  };
  useCommands([{ id: 'session-overview', label: titleOf('session-overview'), group: 'Shell', run }]);
  return null;
}
