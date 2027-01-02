// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is offered of the session in front, whatever view shows it: its actions in the palette and on their keys after
// the prefix, its menu on ctrl+] m, and the menus of a right click on a session, a project or a folder in the side bar.
// The palette also has what makes a project, a track or a scheduled task (make-commands.ts). It draws nothing.
import type { Session } from '@axiboard/shared/remote/dto';
import { launchIndex } from '@axiboard/shared/session-launches';
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { TileStore } from '@axiboard/shared/tile-layout-types';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import { useContext } from 'react';
import type { Handoffs } from '../../../../src/common/ipc/handoff-answers';
import { useCopy } from '../../ui/clipboard';
import { useCommands, useContextMenu } from '../../ui/command-registry';
import type { FrontProps, Navigation, ViewTarget } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import type { LiveSessions } from '../../ui/live-sessions';
import { useLayouts } from '../../ui/pane-layouts';
import type { Command } from '../../ui/palette-model';
import { PreferencesContext } from '../../ui/preferences';
import { useHandoffs } from '../../ui/session-marks';
import { sessionsOf } from '../../ui/sidebar-model';
import type { Link } from '../../link/link';
import { readAgentFacts, useAgentFacts, type AgentFacts } from '../agents/session-agent-menu';
import { attempt } from '../attempt';
import { pageOnScreen } from '../session-overview/memory';
import { stayingOn } from '../session-overview/staying';
import { archiveOlder, openPlaceMenu } from './place-menu';
import { openProjectMenu } from './project-menu';
import { isRunning } from './list-model';
import { makeCommands } from './make-commands';
import { kinOf } from './session-kin';
import type { Deps } from './session-actions';
import { menuOf, openMenu, type MenuFacts } from './session-menu';

/** What the menu of a session needs that the projects and the live states do not say. */
type Marks = Pick<MenuFacts, 'later' | 'laterOff' | 'pulls' | 'changed'>;

const NO_MARKS: Marks = { later: undefined, pulls: [], changed: false };

const MARK_EVENTS: readonly DesktopEvent[] = ['sessions-later-changed', 'session-pull-requests-changed', 'session-changes-changed'];

async function readMarks(link: Link, sessionId: string): Promise<Marks> {
  const none: string[] = [];
  const [later, pulls, changed] = await Promise.all([link.has('get-sessions-later') ? link.request('get-sessions-later') : null, link.has('get-session-pull-requests') ? link.request('get-session-pull-requests') : null, link.has('get-changed-sessions') ? link.request('get-changed-sessions') : none]);
  return { later: later?.isOn ? later.bySession[sessionId] : undefined, laterOff: later?.isOn === false, pulls: pulls?.bySession?.[sessionId] ?? [], changed: changed.includes(sessionId) };
}

/** What the shell knows around a session, beside its marks. */
interface Around {
  readonly layouts: TileStore;
  readonly handoffs: Handoffs;
}

function factsOf(data: LiveSessions, session: Session, { marks, layouts, handoffs, agentic }: Around & { marks: Marks; agentic: AgentFacts }): MenuFacts {
  const id = session.sessionId;
  const kin = kinOf(session, { launches: launchIndex(data.folders), handoffs, running: (other) => isRunning(data, other) });
  return { running: isRunning(data, id), unread: data.notices.ready.has(id), projects: data.projects, inSplit: !!layouts.layoutOf(id), kin, agentic, ...marks };
}

const known = (data: LiveSessions, sessionId: string): Session | undefined => sessionsOf(data).find((session) => session.sessionId === sessionId);

/**
 * The session of an id: from what the shell read, else from all of them, the archived ones too. `reread` reads those
 * again, as the shell's reading does not hold them; `reading` while they are read for the first time.
 */
export function useSession(data: LiveSessions, id: string): { readonly session: Session | undefined; readonly reading: boolean; readonly reread: () => void } {
  const here = known(data, id);
  const missing = id !== '' && !data.loading && !here;
  const all = useLoaded(`front-session:${missing ? id : ''}`, async (link) => (missing ? (await link.request('get-projects', true)).flatMap((folder) => folder.sessions) : []));
  const reading = missing && all.data === undefined && all.error === null;
  return { session: here ?? all.data?.find((session) => session.sessionId === id), reading, reread: all.reload };
}

/** The tabs of a session show these, and the palette has them as views. */
const TABS: ReadonlySet<string> = new Set(['terminal', 'chat']);

function commandsFor(deps: Deps, session: Session, facts: MenuFacts): Command[] {
  const group = `Session · ${sessionTitle(session)}`;
  const items = menuOf(deps, session, facts).filter((item) => !TABS.has(item.id));
  return [{ id: 'session-menu', label: 'Session actions…', group, run: () => void openMenu(deps, session, facts) }, ...items.map(({ id, title, run }) => ({ id, label: title, group, run }))];
}

async function projectMenuAt(deps: Deps, data: LiveSessions, projectId: string): Promise<void> {
  const project = data.projects.find((one) => one.id === projectId);
  if (project) await attempt(deps.dialogs, () => openProjectMenu(deps, project, data.live));
}

/** One a search found may be archived: what the shell reads does not hold it. */
const findSession = async (link: Link, data: LiveSessions, sessionId: string): Promise<Session | undefined> => known(data, sessionId) ?? (await link.request('get-projects', true)).flatMap((folder) => folder.sessions).find((session) => session.sessionId === sessionId);

/** The menu of a session that a right click names: its marks are read now. */
async function menuAt(deps: Deps, data: LiveSessions, { sessionId, ...around }: Around & { sessionId: string }): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const session = await findSession(deps.link, data, sessionId);
    if (session) await openMenu(deps, session, factsOf(data, session, { marks: await readMarks(deps.link, sessionId), agentic: await readAgentFacts(deps.link, session), ...around }));
  });
}

/** The menu of a folder of the side bar, which belongs to no project. */
const folderMenuAt = (deps: Deps, data: LiveSessions, path: string): Promise<boolean> => attempt(deps.dialogs, () => openPlaceMenu(deps, { path, sessions: sessionsOf(data).filter((session) => session.projectPath === path && !session.projectId), live: data.live }));

/** "+ N older" of the side bar: its sessions, named by the row. */
const olderMenuAt = async (deps: Deps, data: LiveSessions, ids: string): Promise<void> => {
  const older = new Set(ids.split('\n'));
  await archiveOlder(
    deps,
    sessionsOf(data).filter((session) => older.has(session.sessionId)),
    data.live,
  );
};

/** What a right click of the side bar names has its own menu. */
function rowMenu(deps: Deps, data: LiveSessions, at: ViewTarget, around: Around): void {
  const older = at.focusOn?.['older'];
  if (older !== undefined) void olderMenuAt(deps, data, older);
  else if (at.sessionId) void menuAt(deps, data, { sessionId: at.sessionId, ...around });
  else if (at.projectId) void projectMenuAt(deps, data, at.projectId);
  else if (at.folder) void folderMenuAt(deps, data, at.folder);
}

/** On a page of cards, what is started or resumed stays on it. */
export function useStaying(data: LiveSessions): Navigation {
  const { navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  return stayingOn(navigation, { preferences, scope: () => pageOnScreen(preferences), knows: (id) => sessionsOf(data).some((session) => session.sessionId === id) });
}

export function SessionFront({ target, data, where = target }: FrontProps): null {
  const { link, dialogs } = useShell();
  const navigation = useStaying(data);
  const copy = useCopy();
  const handoffs = useHandoffs();
  const id = target.sessionId ?? '';
  const { session, reread } = useSession(data, id);
  const marks = useLoaded(`front-marks:${id}`, async (engine) => (id ? await readMarks(engine, id) : undefined), MARK_EVENTS);
  const reload = (): void => {
    data.reload();
    marks.reload();
    reread();
  };
  const deps: Deps = { link, dialogs, navigation, reload, preferences: useContext(PreferencesContext), copy };
  // Marks that cannot be read leave the actions there, without them.
  const read = marks.data ?? (marks.error ? NO_MARKS : undefined);
  const layouts = useLayouts();
  const agentic = useAgentFacts(session);
  const ofSession = session && read ? commandsFor(deps, session, factsOf(data, session, { marks: read, layouts, handoffs, agentic })) : [];
  useCommands([...ofSession, ...makeCommands(deps, data.projects, where.projectId)]);
  useContextMenu((at) => rowMenu(deps, data, at, { layouts, handoffs }));
  return null;
}
