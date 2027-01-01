// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a card (a right click on its title, ⋯, or "." on it), as the desktop's: the page's own entries first,
// its splits in place of the session's, then what can be done with the session, and "Leave out of this search".
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { Navigation } from '../../ui/contract';
import { isRunning } from '../sessions/list-model';
import { menuOf, type MenuFacts, type MenuItem } from '../sessions/session-menu';
import { dismiss, dock, leaveOut, maximize, open, splitCard, undock, type PageContext } from './actions';
import { dockedIds } from './dock';
import { resumedOnPage, startedOnPage } from './memory';

/** What of a session's menu the page has entries of its own for. */
const REPLACED: ReadonlySet<string> = new Set(['terminal', 'split']);

export interface CardFacts {
  readonly projects: readonly Project[];
  /** The sessions that made changes with Axiboard's tools. */
  readonly changed: readonly string[];
}

function menuFacts({ overview }: PageContext, sessionId: string, { projects, changed }: CardFacts): MenuFacts {
  const { facts } = overview.data;
  return { running: isRunning(facts, sessionId), unread: facts.notices.ready.has(sessionId), later: facts.later[sessionId], pulls: facts.pullRequests[sessionId] ?? [], projects, changed: changed.includes(sessionId) };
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
  const known = new Set(sessions.map((session) => session.sessionId));
  const open: Navigation['open'] = (viewId, target) => {
    const { sessionId, focusOn } = target;
    // A "Split…" asks the terminal view for the split: that one goes there.
    if (viewId === 'terminal.live' && sessionId && !focusOn) {
      const stays = known.has(sessionId) ? resumedOnPage : startedOnPage;
      stays(preferences, scope, sessionId);
      return;
    }
    // The New session form comes back to the page once it has started.
    shell.navigation.open(viewId, viewId === 'sessions.new' ? { ...target, focusOn: { ...focusOn, stay: scope } } : target);
  };
  return { ...shell.navigation, open };
}

/** The ids a card stands for: its session, and the earlier ones of its conversation. */
export function standsFor({ overview }: PageContext, sessionId: string): string[] {
  const card = overview.model.groups.flatMap((group) => group.cards).find((one) => one.id === sessionId);
  return [sessionId, ...(card?.earlierIds ?? [])];
}

export function cardItems(context: PageContext, session: Session, extra: CardFacts): MenuItem[] {
  const id = session.sessionId;
  const facts = menuFacts(context, id, extra);
  const { shell, overview } = context;
  const deps = { link: shell.link, dialogs: shell.dialogs, navigation: staying(context), reload: overview.data.reload, preferences: overview.preferences };
  const own = menuOf(deps, session, facts).filter((item) => !REPLACED.has(item.id));
  return [...pageItems(context, session, facts.running), ...own, ...searchItems(context, standsFor(context, id))];
}

export async function openCardMenu(context: PageContext, session: Session, extra: CardFacts): Promise<void> {
  const items = cardItems(context, session, extra);
  const picked = await context.shell.dialogs.pick({ title: sessionTitle(session), choices: items.map(({ id, title, detail }) => ({ id, title, ...(detail ? { detail } : {}) })) });
  await items.find(({ id }) => id === picked)?.run();
}
