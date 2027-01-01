// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the rows of the Sessions list do: Enter, the menu of a row, and the keys of the row the cursor is on.
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { useContext } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { useLiveSessions } from '../../ui/live-sessions';
import { useLayouts } from '../../ui/pane-layouts';
import { PreferencesContext } from '../../ui/preferences';
import { useHandoffs } from '../../ui/session-marks';
import { isRunning, movedPinned, type ListGroup, type SessionRowItem } from './list-model';
import { archiveOlder, groupActions } from './place-menu';
import { archiveEach, change, openSession, stopFound, type Deps } from './session-actions';
import { kinOf } from './session-kin';
import { openMenu, type MenuFacts, type MenuItem } from './session-menu';
import { readAgentFacts } from '../agents/session-agent-menu';
import type { ListPage } from './use-list-page';
import { endUnlessHeld } from './use-search';

export interface ListActions {
  readonly deps: Deps;
  readonly open: (row: SessionRowItem) => void;
  readonly menu: (row: SessionRowItem) => void;
  readonly keys: (row: SessionRowItem | undefined) => KeyBinding[];
}

/** What the menu of a session needs to know of it. */
function useMenuFacts(page: ListPage): (session: Session) => MenuFacts {
  const { projects } = useLiveSessions();
  const layouts = useLayouts();
  const handoffs = useHandoffs();
  const changed = useLoaded('changed-sessions', (engine) => (engine.has('get-changed-sessions') ? engine.request('get-changed-sessions') : Promise.resolve([])), ['session-changes-changed']);
  const { facts } = page;
  const running = (id: string): boolean => isRunning(facts, id);
  return (session) => {
    const id = session.sessionId;
    const kin = kinOf(session, { launches: facts.launches, handoffs, running });
    return { running: running(id), unread: facts.notices.ready.has(id), later: facts.later[id], laterOff: !!facts.laterOff, pulls: facts.pullRequests[id] ?? [], projects, changed: !!changed.data?.includes(id), inSplit: !!layouts.layoutOf(id), kin };
  };
}

type SessionRow = Extract<SessionRowItem, { kind: 'session' | 'earlier' }>;

const sessionOf = (row: SessionRow): Session => (row.kind === 'session' ? row.card.session : row.session);

/** The ids a row stands for: its session, and the earlier ones of its conversation. */
const standsFor = (row: SessionRow): string[] => (row.kind === 'session' ? [row.card.id, ...row.card.earlierIds] : [row.session.sessionId]);

/** The list's own entries of a session's menu: its earlier sessions, and leaving it out of a search. */
function listEntries(page: ListPage, deps: Deps, row: SessionRow): MenuItem[] {
  const { search, sessions, facts, open, toggle } = page;
  const leave = search.query ? [{ id: 'leave-out', title: 'Leave out of this search', run: () => search.leaveOut(standsFor(row)) }] : [];
  if (row.kind !== 'session' || !row.card.earlier) return leave;
  const key = `earlier:${row.card.id}`;
  const all = (): Session[] => sessions.filter((session) => standsFor(row).includes(session.sessionId));
  return [{ id: 'earlier', title: open.has(key) ? 'Hide the earlier sessions' : `Show the ${row.card.earlier} earlier`, run: () => toggle(key) }, { id: 'archive-conversation', title: 'Archive all of this conversation', run: () => archiveEach(deps, all(), (id) => isRunning(facts, id)) }, ...leave];
}

/** A folder's or a project's group has the desktop's actions; the others only fold. */
const actionsOf = (page: ListPage, deps: Deps, group: ListGroup) => groupActions(deps, group, { sessions: page.sessions, projects: page.data.projects, live: page.facts.live });

/** Right shows what a row hides, left hides it: a group's sessions, "+ N older", the earlier ones of a conversation. */
function foldKeys(page: ListPage, row: SessionRowItem | undefined): KeyBinding[] {
  const pair = (hide: () => void, show: () => void): KeyBinding[] => [
    { key: 'left', label: 'fold', run: hide },
    { key: 'right', label: 'fold', run: show },
  ];
  if (row?.kind === 'group') {
    const { key } = row.group;
    return pair(
      () => page.fold(key, true),
      () => page.fold(key, false),
    );
  }
  if (row?.kind !== 'session' || !row.card.earlier) return [];
  const key = `earlier:${row.card.id}`;
  return pair(
    () => page.toggle(key, false),
    () => page.toggle(key, true),
  );
}

/** Shift and an arrow move a pinned session among the pinned ones of its project. */
function orderKeys(page: ListPage, deps: Deps, row: SessionRowItem | undefined): KeyBinding[] {
  if (!page.inProject || row?.kind !== 'session') return [];
  return ([-1, 1] as const).flatMap((step): KeyBinding[] => {
    const ids = movedPinned(page.list.rows, row.card.id, step);
    return ids ? [{ key: step < 0 ? 'shift+up' : 'shift+down', label: 'move', run: () => void change(deps, 'set-pinned-order', ids) }] : [];
  });
}

/** While a search is on: leave a row out, bring them back, stop the running ones it shows. */
function searchKeys(page: ListPage, deps: Deps, row: SessionRowItem | undefined): KeyBinding[] {
  const { search, list, facts } = page;
  if (!search.query) return [];
  const keys: KeyBinding[] = [{ key: 'escape', label: 'end search', run: endUnlessHeld(search.end) }];
  if (row?.kind === 'session' || row?.kind === 'earlier') keys.push({ key: 'x', label: 'leave out', run: () => search.leaveOut(standsFor(row)) });
  if (search.leftOut.size) keys.push({ key: 'r', label: `restore ${search.leftOut.size}`, run: search.restore });
  const busy = (id: string): boolean => !!facts.live[id]?.busy;
  const running = list.found.map((session) => ({ sessionId: session.sessionId, title: sessionTitle(session), busy: busy(session.sessionId) }));
  if (running.length) keys.push({ key: 'shift+x', label: `stop ${running.length} running`, run: () => void stopFound(deps, running, search.query) });
  return keys;
}

export function useListActions(page: ListPage): ListActions {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const copy = useCopy();
  const factsOf = useMenuFacts(page);
  const deps: Deps = { link, dialogs, navigation, reload: page.data.reload, preferences, copy };
  const open = (row: SessionRowItem): void => {
    if (row.kind === 'group') page.fold(row.group.key, !row.folded);
    else if (row.kind === 'older') page.toggle(row.key);
    else openSession(deps, sessionOf(row), (id) => isRunning(page.facts, id));
  };
  const menu = (row: SessionRowItem): void => {
    if (row.kind === 'group') void actionsOf(page, deps, row.group)?.();
    else if (row.kind === 'older') void archiveOlder(deps, row.group.older, page.facts.live);
    // What the agents add is read first: their answer back, a two-agent try, agents to consult.
    else void readAgentFacts(link, sessionOf(row)).then((agentic) => openMenu(deps, sessionOf(row), { ...factsOf(sessionOf(row)), agentic }, listEntries(page, deps, row)));
  };
  const hasMenu = (row: SessionRowItem): boolean => row.kind !== 'group' || !!actionsOf(page, deps, row.group);
  const keys = (row: SessionRowItem | undefined): KeyBinding[] => [...(row && hasMenu(row) ? [{ key: '.', label: 'menu', run: () => menu(row) }] : []), ...foldKeys(page, row), ...orderKeys(page, deps, row), ...searchKeys(page, deps, row)];
  return { deps, open, menu, keys };
}
