// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session with nothing to come back to, once it ends: a plain terminal, or one ended on purpose before it saved a
// message. As on the desktop, its view closes, it leaves its split and no "Back" leads to it. One that died by itself
// before it saved a message keeps its row and what it wrote (ui/dead-sessions.ts).
import type { Folder, Session } from '@axiboard/shared/session-rows';
import { removeTile } from '@axiboard/shared/tile-layout';
import { useContext, useRef } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { exitLineOf } from '../../link/exit-line';
import type { Link } from '../../link/link';
import type { ViewTarget } from '../../ui/contract';
import { dropDead, keepDead } from '../../ui/dead-sessions';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { siblingsOf } from '../../ui/pane-geometry';
import { layoutsIn } from '../../ui/pane-layouts';
import { PreferencesContext, type Preferences } from '../../ui/preferences';
import { sessionsOf } from '../../ui/sidebar-model';
import { isRestarting } from '../../../../src/common/restarting';
import { isSaved, keptStart } from '../sessions/start-again';

interface Ended {
  readonly sessionId: string;
  /** What 'process-exited' says after the session. */
  readonly how: readonly unknown[];
}

/**
 * 'gone': nothing to come back to. 'dead': it died with no conversation saved, and only we still have it. 'saved': it is
 * resumed from its conversation. A CLI the user added that died by itself is kept, unlike a shell: what it wrote says why.
 */
async function fateOf(link: Link, session: Session | undefined, { sessionId, how }: Ended): Promise<'gone' | 'dead' | 'saved'> {
  if (session?.type === 'terminal') return session.otherCli && exitLineOf(how) !== null ? 'dead' : 'gone';
  if (await isSaved(link, sessionId)) return 'saved';
  return exitLineOf(how) === null ? 'gone' : 'dead';
}

/** The CLI the user added that a kept start names, and the row's name, which is the CLI's. */
function otherOf(kept: unknown): Partial<Pick<Session, 'otherCli' | 'name' | 'summary'>> {
  const { id, name } = fieldsOf(kept);
  return typeof id === 'string' && typeof name === 'string' ? { otherCli: { id, name }, name, summary: name } : {};
}

/** The row of one started here that the lists never had, made of what it was started with. */
function startedHere(preferences: Preferences, sessionId: string): Session | undefined {
  const { projectPath, projectId, trackId, runtime, otherCli } = fieldsOf(keptStart(preferences, sessionId));
  if (typeof projectPath !== 'string') return undefined;
  const filed = { ...(typeof projectId === 'string' ? { projectId } : {}), ...(typeof trackId === 'string' ? { trackId } : {}) };
  const cli = typeof runtime === 'string' ? runtime : 'claude';
  const kind = cli === 'terminal' ? { type: 'terminal' as const, ...otherOf(otherCli) } : { runtime: cli };
  return { sessionId, projectPath, modified: new Date().toISOString(), ...filed, ...kind };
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
    dropDead(link, sessionId);
    const next = leavePane(preferences, sessionId);
    // The pane beside it takes the front; with none, the view closes.
    if (front.current === sessionId && next) navigation.follow({ sessionId: next });
    navigation.forget?.(sessionId);
  };
  useEngineEvent(({ event, args: [sessionId, ...how] }) => {
    // One that is restarted comes back.
    if (event !== 'process-exited' || typeof sessionId !== 'string' || isRestarting(sessionId)) return;
    // Read now: the lists read after its end have it no more. One that ends at once may never have been in them.
    const session = sessionsOf(data).find((one) => one.sessionId === sessionId) ?? startedHere(preferences, sessionId);
    void fateOf(link, session, { sessionId, how }).then((fate) => {
      if (fate === 'gone') leave(sessionId);
      // A signal ended it from outside: its command is not to blame.
      else if (fate === 'dead' && session) keepDead(link, session.otherCli ? { ...session, failed: !how[1] } : session);
    });
  });
}
