// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a card (a right click on its title, ⋯, or "." on it), as the desktop's: the page's own entries first,
// its splits in place of the session's, then what can be done with the session, and "Leave out of this search".
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { Navigation } from '../../ui/contract';
import type { Handoffs } from '../../../../src/common/ipc/handoff-answers';
import { readAgentFacts } from '../agents/session-agent-menu';
import { isRunning } from '../sessions/list-model';
import { kinOf } from '../sessions/session-kin';
import { groupActions } from '../sessions/place-menu';
import { menuOf, type MenuFacts, type MenuItem } from '../sessions/session-menu';
import type { Deps } from '../sessions/session-actions';
import { dismiss, dock, leaveOut, maximize, open, splitCard, undock, type PageContext } from './actions';
import { dockedIds } from './dock';
import type { Shown } from './model';
import { stayingOn } from './staying';

/** What of a session's menu the page has entries of its own for. */
const REPLACED: ReadonlySet<string> = new Set(['terminal', 'split']);

export interface CardFacts {
  readonly projects: readonly Project[];
  /** The sessions that made changes with Axiboard's tools. */
  readonly changed: readonly string[];
  /** The sessions that continue another one. */
  readonly handoffs: Handoffs;
  readonly copy: (text: string) => unknown;
  /** What the agents add, read when the menu is opened. */
  readonly agentic?: MenuFacts['agentic'];
}

function menuFacts({ overview }: PageContext, session: Session, { projects, changed, handoffs, agentic }: CardFacts): MenuFacts {
  const { facts } = overview.data;
  const sessionId = session.sessionId;
  const kin = kinOf(session, { launches: facts.launches, handoffs, running: (id) => isRunning(facts, id) });
  return { running: isRunning(facts, sessionId), unread: facts.notices.ready.has(sessionId), later: facts.later[sessionId], laterOff: !!facts.laterOff, pulls: facts.pullRequests[sessionId] ?? [], projects, changed: changed.includes(sessionId), kin, agentic };
}

function splitItems(context: PageContext, id: string, running: boolean): MenuItem[] {
  const split = (title: string, side: 'right' | 'down'): MenuItem => ({ id: `dock-${side}`, title, run: () => splitCard(context, id, side) });
  if (dockedIds(context.overview.dock).includes(id)) return [{ id: 'undock', title: 'Remove from split', run: () => undock(context, id) }, split('Split right…', 'right'), split('Split down…', 'down')];
  if (!running) return [];
  return [{ id: 'dock', title: 'Split', detail: 'beside the cards', run: () => dock(context, id) }, split('New split session…', 'right')];
}

function pageItems(context: PageContext, session: Session, running: boolean): MenuItem[] {
  const { overview } = context;
  const id = session.sessionId;
  const ended = !running && overview.page.places.held.has(id);
  return [
    { id: 'open', title: overview.projectId === null ? 'Open in project' : 'Show in Split', run: () => open(context, session) },
    ...(running ? [{ id: 'maximize', title: 'Maximize', run: () => maximize(context, id) }] : []),
    ...splitItems(context, id, running),
    ...(ended ? [{ id: 'dismiss', title: 'Take the card off the page', run: () => dismiss(context, id) }] : []),
  ];
}

/** During a search a card, and the earlier sessions it stands for, can be left out of it; a docked one is no result. */
function searchItems(context: PageContext, ids: readonly string[]): MenuItem[] {
  const result = context.overview.state.search !== null && !dockedIds(context.overview.dock).includes(String(ids[0]));
  return result ? [{ id: 'leave-out', title: 'Leave out of this search', run: () => leaveOut(context, ids) }] : [];
}

/** What the menu starts stays on the page, as on the desktop: a resume, a fork, a restart, a new session. */
function staying({ shell, overview }: PageContext): Navigation {
  const { preferences, scope, sessions } = overview;
  // Looked up when something is started alone: the menu of each heading is made at every draw.
  return stayingOn(shell.navigation, { preferences, scope: () => scope, knows: (id) => sessions.some((session) => session.sessionId === id) });
}

/** The ids a card stands for: its session, and the earlier ones of its conversation. */
export function standsFor({ overview }: PageContext, sessionId: string): string[] {
  const card = overview.model.groups.flatMap((group) => group.cards).find((one) => one.id === sessionId);
  return [sessionId, ...(card?.earlierIds ?? [])];
}

function depsOf(context: PageContext, copy: CardFacts['copy']): Deps {
  const { shell, overview } = context;
  return { link: shell.link, dialogs: shell.dialogs, navigation: staying(context), reload: overview.data.reload, preferences: overview.preferences, copy };
}

/** The desktop's actions of a folder's or a project's group; undefined for a group of another kind. */
export function groupMenuOf(context: PageContext, group: Shown, copy: CardFacts['copy']): (() => void) | undefined {
  const { sessions, data } = context.overview;
  const actions = groupActions(depsOf(context, copy), group, { sessions, projects: data.projects, live: data.facts.live });
  return actions && (() => void actions());
}

export function cardItems(context: PageContext, session: Session, extra: CardFacts): MenuItem[] {
  const id = session.sessionId;
  const facts = menuFacts(context, session, extra);
  const deps = depsOf(context, extra.copy);
  const own = menuOf(deps, session, facts).filter((item) => !REPLACED.has(item.id));
  return [...pageItems(context, session, facts.running), ...own, ...searchItems(context, standsFor(context, id))];
}

export async function openCardMenu(context: PageContext, session: Session, extra: CardFacts): Promise<void> {
  const items = cardItems(context, session, { ...extra, agentic: await readAgentFacts(context.shell.link, session) });
  const picked = await context.shell.dialogs.pick({ title: sessionTitle(session), choices: items.map(({ id, title, detail }) => ({ id, title, ...(detail ? { detail } : {}) })) });
  await items.find(({ id }) => id === picked)?.run();
}
