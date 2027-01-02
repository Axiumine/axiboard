// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview does: with a card's session (open, resume, stop, maximize, dock, its menu) and with the page
// (filters, search, collapse, new session, "Stop N running"). The names and words are the desktop's.
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { attempt } from '../../ui/attempt';
import { act } from '../../ui/act';
import type { Shell } from '../../ui/hooks';
import { askStopFound } from '../sessions/session-actions';
import { resumeSession } from '../sessions/start-again';
import { forgetEnded } from '../terminal/launch-memory';
import { askSplit } from '../terminal/pane-split';
import type { SplitDirection } from '../../ui/pane-commands';
import { docking, splitInDock, undocking } from './dock';
import { askPage, resorts } from './filters';
import { cardChosen } from './holding';
import { redraw, resort, resumedOnPage, startedOnPage, type PageState } from './memory';
import { runningCards, type Card, type Shown } from './model';
import { foundBy } from './search';
import type { PagePrefs } from './prefs';
import type { Overview } from './use-overview';

export interface PageContext {
  readonly shell: Shell;
  readonly overview: Overview;
}

function put({ overview, shell }: PageContext, part: Partial<PageState>): void {
  // One put in front by hand: keys held for a new session are not for it.
  if (typeof part.front === 'string') cardChosen(shell.link, part.front);
  overview.page.state.set((was) => ({ ...was, ...part }));
}

/** A card the user went to: from now on the cards keep their places. */
export const select = (context: PageContext, key: string): void => {
  context.overview.page.places.early = false;
  put(context, { front: key });
};

export const maximize = (context: PageContext, sessionId: string): void => put(context, { front: sessionId, maximized: context.overview.page.state.get().maximized === sessionId ? null : sessionId });

/** The page the way a session opens from outside it: its terminal, or its chat once it ended. */
export function open({ shell, overview }: PageContext, session: Session): void {
  const running = overview.data.facts.live[session.sessionId]?.exited === false;
  shell.navigation.open(running || session.type === 'terminal' ? 'terminal.live' : 'sessions.chat', { sessionId: session.sessionId });
}

/** Resumed from the page, it stays on it. A CLI the user added has nothing to resume: it is shown, and starts nothing. */
export async function resume(context: PageContext, sessionId: string): Promise<void> {
  const { shell, overview } = context;
  if (overview.sessions.some((one) => one.sessionId === sessionId && one.otherCli)) {
    shell.navigation.open('terminal.live', { sessionId });
    return;
  }
  await attempt(shell.dialogs, async () => {
    const resumed = await resumeSession(shell.link, overview.preferences, { sessionId });
    resumedOnPage(overview.preferences, overview.scope, resumed);
    overview.data.reload();
  });
}

/** A card that ended goes off the page, or a docked session out of the dock. */
export function dismiss(context: PageContext, sessionId: string): void {
  const { shell, overview } = context;
  if (overview.dock) overview.save({ ...overview.prefs, dock: undocking(overview.dock, sessionId) });
  overview.page.places.held.delete(sessionId);
  redraw(overview.page);
  void forgetEnded(shell.link, sessionId);
}

export async function stop(context: PageContext, session: Session): Promise<void> {
  const { shell, overview } = context;
  if (!(await shell.dialogs.confirm({ title: 'Stop this session?', text: sessionTitle(session), yes: 'Stop', danger: true }))) return;
  if (!(await attempt(shell.dialogs, () => act(shell.link, 'stop-session', session.sessionId)))) return;
  overview.page.places.held.delete(session.sessionId);
  redraw(overview.page);
  overview.data.reload();
}

/** The closed sessions the card stands for too: one of them is resumed. */
export async function askEarlier(context: PageContext, card: Card): Promise<void> {
  const { shell, overview } = context;
  const earlier = card.earlierIds.flatMap((id) => overview.sessions.filter((session) => session.sessionId === id));
  const chosen = await shell.dialogs.pick({ title: 'Resume an earlier session', choices: earlier.map((session) => ({ id: session.sessionId, title: sessionTitle(session) })) });
  if (chosen !== null) await resume(context, chosen);
}

/** Saves the dock, with the session in front and no card over the page, as the desktop focuses what it moves. */
function moveToDock(context: PageContext, sessionId: string, next: PagePrefs['dock']): void {
  context.overview.save({ ...context.overview.prefs, dock: next });
  put(context, { front: sessionId, maximized: null });
}

export function dock(context: PageContext, sessionId: string): void {
  moveToDock(context, sessionId, docking(context.overview.dock, sessionId));
}

export function undock(context: PageContext, sessionId: string): void {
  moveToDock(context, sessionId, undocking(context.overview.dock, sessionId));
}

/** A new session docked beside this one, which is docked too, as the desktop's "New split session". */
export async function splitCard(context: PageContext, beside: string, side: SplitDirection): Promise<void> {
  const { shell, overview } = context;
  await attempt(shell.dialogs, async () => {
    const added = await askSplit(shell, overview.preferences, { title: `Split ${side}: with which session?`, beside, target: {}, side, dock: overview.scope });
    if (!added) return;
    // On the choices as they are by then: they may have changed while the user chose.
    splitInDock(overview.preferences, overview.scope, { beside, added: added.sessionId, side });
    startedOnPage(overview.preferences, overview.scope, added.sessionId);
  });
}

/** Saves choices; a change of what is listed, or of its order, puts the cards in it from the first page. */
export function change({ overview }: PageContext, prefs: PagePrefs): void {
  overview.save(prefs);
  if (resorts(overview.prefs.view, prefs.view) || prefs.mode !== overview.prefs.mode) resort(overview.page);
}

export async function filterAndView(context: PageContext): Promise<void> {
  const { shell, overview } = context;
  const next = await askPage(shell.dialogs, { ...overview.prefs, view: overview.view }, { names: overview.names, inProject: overview.projectId !== null });
  if (next) change(context, next);
}

/** A new or ended search draws the page anew, in the sort's order; only the same query keeps what was left out. */
function searched(context: PageContext, search: PageState['search']): void {
  const same = search !== null && search.query === context.overview.page.state.get().search?.query;
  put(context, { search, ...(same ? {} : { leftOut: new Set<string>() }) });
  resort(context.overview.page);
}

export const endSearch = (context: PageContext): void => searched(context, null);

/** Runs the search written; an empty one ends the search there was. An answer that is no longer `wanted` is dropped. */
export async function runSearch(context: PageContext, query: string, wanted: () => boolean = () => true): Promise<void> {
  const { shell, overview } = context;
  if (!query) {
    if (overview.page.state.get().search) endSearch(context);
    return;
  }
  const { where, messages } = overview.prefs;
  await attempt(shell.dialogs, async () => {
    // Every session, the archived ones too: the page may not hold them yet.
    const all = (await shell.link.request('get-projects', true)).flatMap((folder) => folder.sessions);
    const ids = await foundBy(shell.link, query, { sessions: all, projects: overview.data.facts.projects, where, messages });
    if (wanted()) searched(context, { query, ids });
  });
}

export const leaveOut = (context: PageContext, ids: readonly string[]): void => put(context, { leftOut: new Set([...context.overview.state.leftOut, ...ids]) });

export const restore = (context: PageContext): void => put(context, { leftOut: new Set() });

/** "Stop N running": every running session the search shows, after one confirmation. */
export async function stopResults(context: PageContext): Promise<void> {
  const { shell, overview } = context;
  const sessions = runningCards(overview.model.groups).map((card) => ({ sessionId: card.id, title: sessionTitle(card.session), busy: Boolean(overview.data.facts.live[card.id]?.busy) }));
  // Offered during a search alone.
  if (!(await askStopFound(shell.dialogs, sessions, String(overview.state.search?.query)))) return;
  for (const { sessionId } of sessions) {
    // One that cannot be stopped is said, and the others are stopped all the same.
    if (await attempt(shell.dialogs, () => act(shell.link, 'stop-session', sessionId))) overview.page.places.held.delete(sessionId);
  }
  overview.data.reload();
}

/** Puts the cursor on the first card of a group, or on the first of those it held back. */
function goToFirst(context: PageContext, { key }: Shown, part: 'cards' | 'older'): void {
  for (const group of context.overview.model.groups.filter((one) => one.key === key)) for (const card of group[part].slice(0, 1)) put(context, { front: card.id });
}

/** Collapses or expands a group. The cursor goes into the folded row with its card, and back out to the first card. */
export function fold(context: PageContext, group: Shown): void {
  const { overview } = context;
  const { collapsed } = overview.prefs;
  const folds = !collapsed.includes(group.key);
  overview.save({ ...overview.prefs, collapsed: folds ? [...collapsed, group.key] : collapsed.filter((key) => key !== group.key) });
  const row = `folded:${group.key}`;
  const { front } = overview.page.state.get();
  if (folds && group.items.some((item) => item.key === front)) select(context, row);
  if (!folds && front === row) goToFirst(context, group, 'cards');
}

/** "+ N older": the group shows every closed card until the program ends. A cursor on it goes to the first of them. */
export function expand(context: PageContext, group: Shown): void {
  const { expanded, front } = context.overview.page.state.get();
  put(context, { expanded: new Set([...expanded, group.key]) });
  if (front === `older:${group.key}`) goToFirst(context, group, 'older');
}

/** A new session from the page: in the folder or project of a group when its heading asked. The page comes back. */
export function newSession({ shell, overview }: PageContext, group?: Shown): void {
  const projectId = group?.projectId ?? overview.projectId;
  const folder = group?.kind === 'folder' && group.path ? { folder: group.path } : {};
  shell.navigation.open('sessions.new', { ...(projectId ? { projectId } : {}), ...folder, focusOn: { stay: overview.scope } });
}
