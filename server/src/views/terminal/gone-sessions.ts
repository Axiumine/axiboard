// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session with nothing to come back to, once it ends: a plain terminal, or one ended on purpose before it saved a
// message. As on the desktop, its view closes, it leaves its split and no "Back" leads to it.
import type { Folder } from '@axiboard/shared/session-rows';
import { removeTile } from '@axiboard/shared/tile-layout';
import { useContext, useRef } from 'react';
import { exitLineOf } from '../../link/exit-line';
import type { Link } from '../../link/link';
import type { ViewTarget } from '../../ui/contract';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { siblingsOf } from '../../ui/pane-geometry';
import { layoutsIn } from '../../ui/pane-layouts';
import { PreferencesContext, type Preferences } from '../../ui/preferences';
import { sessionsOf } from '../../ui/sidebar-model';
import { isRestarting } from '../session-overview/memory';
import { isSaved } from '../sessions/start-again';

interface Ended {
  readonly sessionId: string;
  /** What 'process-exited' says after the session. */
  readonly how: readonly unknown[];
}

/** One that died keeps what it said; one that saved a conversation is resumed from it. */
async function isGone(link: Link, folders: readonly Folder[], { sessionId, how }: Ended): Promise<boolean> {
  if (sessionsOf({ folders }).find((one) => one.sessionId === sessionId)?.type === 'terminal') return true;
  return exitLineOf(how) === null && !(await isSaved(link, sessionId));
}

/** Takes the session's pane out of its split; answers the session beside it. */
function leavePane(preferences: Preferences, sessionId: string): string | undefined {
  const layouts = layoutsIn(preferences);
  const layout = layouts.layoutOf(sessionId);
  if (!layout) return undefined;
  const [next] = siblingsOf(layout.tree, sessionId);
  layouts.set(layout.id, removeTile(layout.tree, sessionId));
  return next;
}

export function useGoneSessions(target: ViewTarget, data: { readonly folders: readonly Folder[] }): void {
  const { link, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  // Where the interface is by the time the lists have answered.
  const front = useRef(target.sessionId);
  front.current = target.sessionId;
  const leave = (sessionId: string): void => {
    const next = leavePane(preferences, sessionId);
    // The pane beside it takes the front; with none, the view closes.
    if (front.current === sessionId && next) navigation.follow({ sessionId: next });
    navigation.forget?.(sessionId);
  };
  useEngineEvent(({ event, args: [sessionId, ...how] }) => {
    // One that is restarted comes back.
    if (event !== 'process-exited' || typeof sessionId !== 'string' || isRestarting(sessionId)) return;
    void isGone(link, data.folders, { sessionId, how }).then((gone) => {
      if (gone) leave(sessionId);
    });
  });
}
