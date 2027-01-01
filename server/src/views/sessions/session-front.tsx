// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is offered of the session in front, whatever view shows it: its actions in the palette and on their keys after
// the prefix, its menu on ctrl+] m, and the menu of a right click on a session in the side bar. It draws nothing.
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import { useCommands, useContextMenu } from '../../ui/command-registry';
import type { FrontProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import type { LiveSessions } from '../../ui/live-sessions';
import type { Command } from '../../ui/palette-model';
import { sessionsOf } from '../../ui/sidebar-model';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';
import { isRunning } from './list-model';
import type { Deps } from './session-actions';
import { menuOf, openMenu, type MenuFacts } from './session-menu';

/** What the menu of a session needs that the projects and the live states do not say. */
type Marks = Pick<MenuFacts, 'later' | 'pulls' | 'changed'>;

const NO_MARKS: Marks = { later: undefined, pulls: [], changed: false };

const MARK_EVENTS: readonly DesktopEvent[] = ['sessions-later-changed', 'session-pull-requests-changed', 'session-changes-changed'];

async function readMarks(link: Link, sessionId: string): Promise<Marks> {
  const none: string[] = [];
  const [later, pulls, changed] = await Promise.all([link.has('get-sessions-later') ? link.request('get-sessions-later') : null, link.has('get-session-pull-requests') ? link.request('get-session-pull-requests') : null, link.has('get-changed-sessions') ? link.request('get-changed-sessions') : none]);
  return { later: later?.isOn ? later.bySession[sessionId] : undefined, pulls: pulls?.bySession?.[sessionId] ?? [], changed: changed.includes(sessionId) };
}

const factsOf = (data: LiveSessions, sessionId: string, marks: Marks): MenuFacts => ({ running: isRunning(data, sessionId), unread: data.notices.ready.has(sessionId), projects: data.projects, ...marks });

const known = (data: LiveSessions, sessionId: string): Session | undefined => sessionsOf(data).find((session) => session.sessionId === sessionId);

/**
 * The session of an id: from what the shell read, else from all of them, the archived ones too. `reread` reads those
 * again, as the shell's reading does not hold them.
 */
function useSession(data: LiveSessions, id: string): { readonly session: Session | undefined; readonly reread: () => void } {
  const here = known(data, id);
  const missing = id !== '' && !data.loading && !here;
  const all = useLoaded(`front-session:${missing ? id : ''}`, async (link) => (missing ? (await link.request('get-projects', true)).flatMap((folder) => folder.sessions) : []));
  return { session: here ?? all.data?.find((session) => session.sessionId === id), reread: all.reload };
}

/** The tabs of a session show these, and the palette has them as views. */
const TABS: ReadonlySet<string> = new Set(['terminal', 'chat']);

function commandsFor(deps: Deps, session: Session, facts: MenuFacts): Command[] {
  const group = `Session · ${sessionTitle(session)}`;
  const items = menuOf(deps, session, facts).filter((item) => !TABS.has(item.id));
  return [{ id: 'session-menu', label: 'Session actions…', group, run: () => void openMenu(deps, session, facts) }, ...items.map(({ id, title, run }) => ({ id, label: title, group, run }))];
}

/** The menu of a session that a right click names: its marks are read now. */
async function menuAt(deps: Deps, data: LiveSessions, sessionId: string): Promise<void> {
  const session = known(data, sessionId);
  if (!session) return;
  await attempt(deps.dialogs, async () => openMenu(deps, session, factsOf(data, sessionId, await readMarks(deps.link, sessionId))));
}

export function SessionFront({ target, data }: FrontProps): null {
  const { link, dialogs, navigation } = useShell();
  const id = target.sessionId ?? '';
  const { session, reread } = useSession(data, id);
  const marks = useLoaded(`front-marks:${id}`, async (engine) => (id ? readMarks(engine, id) : undefined), MARK_EVENTS);
  const reload = (): void => {
    data.reload();
    marks.reload();
    reread();
  };
  const deps: Deps = { link, dialogs, navigation, reload };
  // Marks that cannot be read leave the actions there, without them.
  const read = marks.data ?? (marks.error ? NO_MARKS : undefined);
  useCommands(session && read ? commandsFor(deps, session, factsOf(data, id, read)) : []);
  useContextMenu((at) => {
    if (at.sessionId) void menuAt(deps, data, at.sessionId);
  });
  return null;
}
