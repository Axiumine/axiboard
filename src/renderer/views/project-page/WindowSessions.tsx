// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab of a project's own window: its sessions, and the conversation of the one chosen. The terminals are in the
// main window alone.
import { Suspense, lazy } from 'react';
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appValue } from '../../app/shell/state';
import { useSessionStatusVersion } from '../../state/session-status';
import { useObservable, useValue } from '../../state/useStore';
import { showContextMenu } from '../../ui/context-menu';
import { SessionStateMark } from '../../ui/SessionStateMark';
import { sessionEventTime } from '../../app/shell/activity';
import { projectHelpers } from '../projects/helpers-island';
import { sessionMenuItems } from '../projects/menus-items';
import type { PProject, PSession } from '../projects/types';
import { windowSession } from './window-session';

/** Its own chunk, as in the main window: a window that stays on another tab never loads it. */
const ChatPanel = lazy(async () => ({ default: (await import('../chat/ChatPanel')).ChatPanel }));

/** The last one used first, as in the lists. */
const sessionsOf = (project: PProject): PSession[] => [...projectHelpers().projectSessionsAll(project)].sort((a, b) => sessionEventTime(b) - sessionEventTime(a));

function SessionRow({ session, isChosen }: Readonly<{ session: PSession; isChosen: boolean }>): ReactElement {
  const openMenu = (event: MouseEvent): void => {
    event.preventDefault();
    showContextMenu(sessionMenuItems(session), { x: event.clientX, y: event.clientY });
  };
  const helpers = projectHelpers();
  return (
    <button type="button" className={`window-session${isChosen ? ' is-chosen' : ''}`} aria-current={isChosen ? 'true' : undefined} onClick={() => windowSession.set(session.sessionId)} onContextMenu={openMenu}>
      <SessionStateMark activityOf={() => helpers.sessionActivity(session)} />
      <span className="window-session-title">{helpers.sessionTitle(session)}</span>
    </button>
  );
}

/** The arrows go along the list, as in the sidebar. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  const rows = [...event.currentTarget.querySelectorAll('button')];
  const at = rows.findIndex((row) => row === event.target);
  rows[at + step]?.focus();
  event.preventDefault();
}

export function WindowSessions({ project }: Readonly<{ project: PProject }>): ReactElement {
  useSessionStatusVersion();
  useObservable(appValue('cachedProjectTreeAll'));
  const chosen = useValue(windowSession);
  const sessions = sessionsOf(project);
  const [latest] = sessions;
  if (!latest) return <p className="window-sessions-none">This project has no sessions yet.</p>;
  const shown = sessions.find(({ sessionId }) => sessionId === chosen) ?? latest;
  const openTerminal = (): void => void window.api.runInMainWindow('selectSession', [shown]);
  return (
    <div className="window-sessions">
      <nav className="window-sessions-list" aria-label="Sessions" onKeyDown={moveFocus}>
        {sessions.map((session) => (
          <SessionRow key={session.sessionId} session={session} isChosen={session === shown} />
        ))}
      </nav>
      <div className="window-sessions-chat">
        <div className="window-sessions-head">
          <h3>{projectHelpers().sessionTitle(shown)}</h3>
          <button type="button" className="ws-btn ws-btn--sm" title="The terminal is in the main window" onClick={openTerminal}>
            Open terminal
          </button>
        </div>
        <Suspense fallback={null}>
          <ChatPanel sessionId={shown.sessionId} onOpenTerminal={openTerminal} />
        </Suspense>
      </div>
    </div>
  );
}

let shownIn: HTMLElement | null = null;

/** The page took the tab's body away, for another tab or project: the conversation is read no more. */
export function leaveWindowSessions(): void {
  if (!shownIn || shownIn.isConnected) return;
  unmountIsland(shownIn);
  shownIn = null;
}

/** It stays as it is when the page is drawn again around it: what is being written in it would be lost. */
export function renderWindowSessions(project: PProject, body: HTMLElement): void {
  shownIn = body;
  mountIsland(body, <WindowSessions project={project} />);
}
