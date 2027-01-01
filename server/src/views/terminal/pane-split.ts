// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which session to put beside another: a new plain terminal in its folder, or one that runs and is not on screen.
import { isList } from '@axiboard/shared/is-record';
import { cliLabel, liveFromStates, sessionTitle, type Folder } from '@axiboard/shared/session-rows';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Choice, Dialogs, ViewTarget } from '../../ui/contract';
import { sessionsOf } from '../../ui/sidebar-model';
import { launchedId } from './session-terminal';

export const NEW_TERMINAL = 'new:terminal';

/** The target of the session that goes beside: the view follows it. */
type Beside = ViewTarget & { readonly sessionId: string };

/** The sessions that run and are not among `shown`, after a new terminal. */
export function besideChoices(states: unknown, folders: readonly Folder[], shown: readonly string[]): Choice[] {
  const known = new Map(sessionsOf({ folders }).map((session) => [session.sessionId, session]));
  const running = Object.entries(liveFromStates(isList(states) ? states : [])).filter(([id, state]) => !state.exited && !shown.includes(id));
  return [
    { id: NEW_TERMINAL, title: 'New terminal here' },
    ...running.map(([id]) => {
      const session = known.get(id);
      return session ? { id, title: sessionTitle(session), detail: cliLabel(session) } : { id, title: id };
    }),
  ];
}

export interface BesideAsked {
  readonly title: string;
  /** The sessions on screen already. */
  readonly shown: readonly string[];
  /** The session it goes beside: a new terminal starts in its folder. */
  readonly beside: string;
  /** Where the view is, for a session the list does not hold. */
  readonly target: ViewTarget;
}

/** A session just started is in no list yet: its target says where it is. */
async function newTerminal(link: Link, folders: readonly Folder[], { beside, target }: BesideAsked): Promise<Beside | null> {
  const session = sessionsOf({ folders }).find((one) => one.sessionId === beside);
  const projectPath = session?.projectPath ?? target.folder;
  const projectId = session?.projectId ?? target.projectId;
  const project: ViewTarget = projectId ? { projectId } : {};
  const sessionId = launchedId(await act(link, 'launch-session', { mode: 'new', runtime: 'terminal', projectPath, ...project }));
  return sessionId ? { sessionId, ...project, ...(projectPath ? { folder: projectPath } : {}) } : null;
}

/** The session to put beside, starting it if it is a new one; null when the user leaves it. */
export async function askBeside(link: Link, dialogs: Dialogs, asked: BesideAsked): Promise<Beside | null> {
  const [states, folders] = await Promise.all([link.request('get-session-states'), link.request('get-projects', false)]);
  const chosen = await dialogs.pick({ title: asked.title, choices: besideChoices(states, folders, asked.shown) });
  if (chosen === NEW_TERMINAL) return newTerminal(link, folders, asked);
  return chosen === null ? null : { sessionId: chosen };
}
