// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview: every open session as a card with its live terminal, for all projects, and as the Cards of one
// project's sessions. The card in front is the session in front of the whole interface (Navigation.follow): its actions
// are the session's, and its terminal takes the keys.
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useCommands } from '../../ui/command-registry';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { useLiveSessions } from '../../ui/live-sessions';
import { PaneBoard } from '../../ui/pane-board';
import { PreferencesContext } from '../../ui/preferences';
import { SearchField } from '../../ui/search-field';
import { useHandoffs } from '../../ui/session-marks';
import { Message } from '../../ui/state';
import { agentMarks } from '../agents/session-agent-menu';
import { isRunning } from '../sessions/list-model';
import { askEarlier, change, dismiss, dock, endSearch, expand, filterAndView, fold, maximize, newSession, restore, resume, select, stop, stopResults, undock, type PageContext } from './actions';
import { Board } from './board';
import { ClosedCard, FoldedRow, Heading, LiveCard, OlderCard, type Button, type TitleProps } from './card';
import { dockedIds } from './dock';
import { DockPane } from './dock-pane';
import { chipsOf } from './filters';
import { PageHeader, SearchLine, type Action } from './header';
import { NOTHING_PLACED, type Arranged, type Cell, type Heading as Headed } from './layout';
import { pageMemory, putAside, rekeyPages, resort, resumedOnPage, showPage, showSession } from './memory';
import { groupMenuOf, openCardMenu } from './menu';
import { emptyText, isGrouped, type Card } from './model';
import { pageCommands, pageKeys, turn, type Front, type Page } from './page-keys';
import { WHERE_NAMES } from './prefs';
import { useOverview, type Asked, type Overview } from './use-overview';
import { useTypedSearch, type TypedSearch } from './use-typed-search';

/** What the cursor can be on: every card and row, then the docked sessions. */
const keysOf = ({ groups, dock: tree }: Overview): string[] => [...groups.flatMap((group) => group.items.map((item) => item.key)), ...dockedIds(tree)];

/** The one chosen, else the first card, else the first docked session. One just started or resumed is in front before it has a card: no other card takes its keys meanwhile. */
function chosenOf(overview: Overview): string | null {
  const { front } = overview.state;
  const keys = keysOf(overview);
  if (front !== null && (keys.includes(front) || overview.page.places.pending.has(front))) return front;
  return keys[0] ?? null;
}

/** The item in front, and how it is seen. */
function frontOf(overview: Overview): Front {
  const { groups, dock: tree, data } = overview;
  const items = groups.flatMap((group) => group.items);
  const chosen = chosenOf(overview);
  const item = items.find((one) => one.key === chosen);
  const sessionId = chosen !== null && (item?.kind === 'card' || dockedIds(tree).includes(chosen)) ? chosen : null;
  // One resumed a moment ago in its terminal has the keys already: the page takes none of what is typed in it.
  const { held, pending } = overview.page.places;
  const live = sessionId !== null && (isRunning(data.facts, sessionId) || (pending.has(sessionId) && held.has(sessionId)));
  return { key: chosen, item, sessionId, live };
}

/** The choice stays on its card as others come and go, and is said to the shell: its actions are that session's. */
function useFront(overview: Overview, front: Front, { target, focused }: ViewProps): void {
  const { navigation } = useShell();
  const { page, state, data, projectId, preferences } = overview;
  const { key, sessionId } = front;
  // The card that filled the page is gone: the page is whole again.
  const gone = !data.loading && state.maximized !== null && !keysOf(overview).includes(state.maximized);
  useEffect(() => {
    if (gone) page.state.set((was) => ({ ...was, maximized: null }));
  }, [gone, page]);
  useEffect(() => {
    if (!data.loading && key !== null && key !== state.front) page.state.set((was) => ({ ...was, front: key }));
  }, [key, state.front, data.loading, page]);
  useEffect(() => {
    if (!focused || data.loading || target.sessionId === (sessionId ?? undefined)) return;
    navigation.follow({ ...(projectId ? { projectId } : {}), ...(sessionId ? { sessionId } : {}) });
  }, [focused, data.loading, sessionId, target.sessionId, projectId, navigation]);
  useEffect(() => {
    showSession(preferences, sessionId);
    return () => showSession(preferences, null);
  }, [preferences, sessionId]);
}

/** Resumed in its card or pane under another id: it keeps its place, and stays in front. */
function takeOver({ preferences, scope }: Overview, from: string, to: string): void {
  rekeyPages(preferences, from, to);
  resumedOnPage(preferences, scope, to);
}

interface Drawing {
  readonly page: Page;
  readonly focused: boolean;
  /** The group of each card, where the layout has no headings. */
  readonly groupOf: (card: Card) => string | undefined;
}

/** What is common to a live card and a closed one. */
function titleOf({ page, groupOf }: Drawing, card: Card, width: number): Omit<TitleProps, 'buttons'> {
  const { context, front, menu } = page;
  const { data } = context.overview;
  return { card, facts: data.facts, now: data.now, width, selected: front.key === card.id, group: groupOf(card), onPress: () => select(context, card.id), onMenu: () => menu(card.id) };
}

function liveButtons({ page }: Drawing, card: Card, running: boolean): Button[] {
  const { context, menu } = page;
  const more = { mark: '⋯', run: () => menu(card.id) };
  const agent = agentMarks(context.shell.navigation, card.session);
  if (!running) return [...agent, more, { mark: '✕', run: () => dismiss(context, card.id) }];
  return [...agent, { mark: '◫', run: () => dock(context, card.id) }, { mark: '⤢', run: () => maximize(context, card.id) }, more, { mark: '■', run: () => void stop(context, card.session) }];
}

function sessionCard(drawing: Drawing, card: Card, width: number): ReactNode {
  const { page, focused } = drawing;
  const { context, front, menu } = page;
  const { overview } = context;
  const title = titleOf(drawing, card, width);
  const running = isRunning(overview.data.facts, card.id);
  if (!running && !overview.page.places.held.has(card.id)) {
    return <ClosedCard {...title} buttons={[...agentMarks(context.shell.navigation, card.session), { mark: '⋯', run: () => menu(card.id) }]} onResume={() => void resume(context, card.id)} onEarlier={() => void askEarlier(context, card)} />;
  }
  const resumed = (to: string): void => takeOver(overview, card.id, to);
  return <LiveCard {...title} buttons={liveButtons(drawing, card, running)} focused={focused && front.key === card.id} onResumed={resumed} />;
}

function cardOf(drawing: Drawing, { item, width }: Cell): ReactNode {
  if (item.kind === 'card') return sessionCard(drawing, item.card, width);
  const { context, front } = drawing.page;
  const { group } = item;
  const selected = front.key === item.key;
  return item.kind === 'older' ? <OlderCard group={group} selected={selected} onPress={() => expand(context, group)} /> : <FoldedRow group={group} selected={selected} onPress={() => fold(context, group)} />;
}

function headingOf({ context, groupMenu }: Page, { group, y }: Headed): ReactNode {
  const startsHere = group.kind === 'folder' || group.kind === 'project';
  return <Heading key={group.key} group={group} y={y} onFold={() => fold(context, group)} onNew={startsHere ? () => newSession(context, group) : undefined} onMenu={groupMenu(group)} />;
}

/** The layouts that go across have no headings: a card says its group. */
function groupNames({ prefs, view, model, groups }: Overview): (card: Card) => string | undefined {
  const across = prefs.mode === 'grid-across' || prefs.mode === 'columns';
  if (!across || !isGrouped(view, model.groups)) return () => undefined;
  const names = new Map(groups.flatMap((group) => group.items.map((item) => [item.key, group.label] as const)));
  return (card) => names.get(card.id);
}

interface Boarded {
  readonly drawing: Drawing;
  readonly drawn: { current: Arranged };
  readonly onPaged: (page: number, pages: number) => void;
}

function Cards({ drawing, drawn, onPaged }: Boarded): ReactNode {
  const { context, front } = drawing.page;
  const { prefs, view, model, groups, state, data, page } = context.overview;
  const empty = data.loading ? 'Loading…' : emptyText(view, !!state.search);
  const grid = { mode: prefs.mode, cols: prefs.cols, rows: prefs.rows, grouped: isGrouped(view, model.groups) };
  return <Board groups={groups} grid={grid} front={front.key} maximized={state.maximized} places={page.places} drawn={drawn} onPaged={onPaged} empty={empty} card={(cell) => cardOf(drawing, cell)} heading={(heading) => headingOf(drawing.page, heading)} />;
}

function dockPane({ page, focused }: Drawing, sessionId: string): ReactNode {
  const { context, front, menu } = page;
  const { overview } = context;
  const session: Session | undefined = overview.sessions.find((one) => one.sessionId === sessionId);
  const inFront = front.key === sessionId;
  const resumed = (to: string): void => takeOver(overview, sessionId, to);
  return (
    <DockPane sessionId={sessionId} name={session ? sessionTitle(session) : 'Session'} front={inFront} focused={focused && inFront} onPress={() => select(context, sessionId)} onMenu={() => menu(sessionId)} onMaximize={() => maximize(context, sessionId)} onRemove={() => undock(context, sessionId)} onResumed={resumed} />
  );
}

/** The cards, with the docked sessions beside them; a maximized docked session fills the page. */
function Body({ drawing, drawn, onPaged }: Boarded): ReactNode {
  const { context, front } = drawing.page;
  const { dock: tree, state, prefs, save } = context.overview;
  const docked = dockedIds(tree);
  const cards = <Cards drawing={drawing} drawn={drawn} onPaged={onPaged} />;
  const full = docked.find((id) => id === state.maximized);
  if (full !== undefined) return dockPane(drawing, full);
  // While a card fills the page it is alone on it.
  if (!tree || state.maximized) return cards;
  const pane = docked.find((id) => id === front.key) ?? String(docked[0]);
  return <PaneBoard tree={tree} front={pane} maximized={false} pane={(id) => dockPane(drawing, id)} cards={cards} onResize={(next) => save({ ...prefs, dock: next })} />;
}

/** The search field while it is written, else the line of what the search found. */
function Searching({ page, search, focused, actions }: Readonly<{ page: Page; search: TypedSearch; focused: boolean; actions: readonly Action[] }>): ReactNode {
  const { overview } = page.context;
  const { state, model, prefs } = overview;
  if (search.typed !== null) {
    return <SearchField query={search.typed} where={WHERE_NAMES[prefs.where]} focused={focused} onType={search.type} onKeep={search.keep} onEnd={search.end} onWhere={search.where} />;
  }
  return state.search ? <SearchLine query={state.search.query} results={model.total} actions={actions} /> : null;
}

function Head({ page, paged, search, focused }: Readonly<{ page: Page; paged: { page: number; pages: number }; search: TypedSearch; focused: boolean }>): ReactNode {
  const { context } = page;
  const { overview } = context;
  const { model, view, names, prefs, dock: tree, data, state, projectId } = overview;
  const docked = dockedIds(tree);
  const dockedRunning = docked.filter((id) => isRunning(data.facts, id)).length;
  const chips = chipsOf(view, names).map(({ label, off }) => ({ label, run: () => change(context, { ...prefs, view: off }) }));
  const actions = [
    { label: '+ New', run: () => newSession(context) },
    { label: 'View', run: () => void filterAndView(context) },
    { label: 'Re-sort', run: () => resort(overview.page) },
  ];
  const results = [...(model.running ? [{ label: `[Stop ${model.running} running]`, run: () => void stopResults(context) }] : []), ...(state.leftOut.size ? [{ label: `[Restore ${state.leftOut.size} left out]`, run: () => restore(context) }] : []), { label: '[End search]', run: () => endSearch(context) }];
  return (
    <>
      <PageHeader title={projectId === null} total={model.total + docked.length} running={model.running + dockedRunning} chips={chips} page={paged.page} pages={paged.pages} onPage={(step) => turn(page, step)} actions={actions} />
      <Searching page={page} search={search} focused={focused} actions={results} />
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
    </>
  );
}

/**
 * The menus of the page: a card's, with what it reads beyond the page (the projects to move to, who made changes with
 * Axiboard's tools, who continues whom), and a group's.
 */
function useMenus(context: PageContext): Pick<Page, 'menu' | 'groupMenu'> {
  const { projects } = useLiveSessions();
  const handoffs = useHandoffs();
  const copy = useCopy();
  const changed = useLoaded('changed-sessions', (engine) => (engine.has('get-changed-sessions') ? engine.request('get-changed-sessions') : Promise.resolve([])), ['session-changes-changed']);
  const menu = (sessionId: string): void => {
    const session = context.overview.sessions.find((one) => one.sessionId === sessionId);
    select(context, sessionId);
    if (session) void openCardMenu(context, session, { projects, changed: changed.data ?? [], handoffs, copy });
  };
  return { menu, groupMenu: (group) => groupMenuOf(context, group, copy) };
}

/** While this page is on screen, what is started from the palette or the keys stays on it. */
function useOnScreen({ scope }: Asked, focused: boolean): void {
  const preferences = useContext(PreferencesContext);
  useEffect(() => {
    showPage(preferences, scope);
    return () => showPage(preferences, null);
  }, [preferences, scope]);
  // With the keyboard on the side bar, what is typed is the side bar's (holding.ts).
  useEffect(() => {
    putAside(preferences, !focused);
    return () => putAside(preferences, false);
  }, [preferences, focused]);
}

/**
 * Opened about a session, as from its tabs: its card is the one in front. Not while one started from here is on its way:
 * back from its form, the page still says the session that was in front before.
 */
function useOpenedOn({ scope }: Asked, { sessionId }: ViewTarget): void {
  const preferences = useContext(PreferencesContext);
  useState(() => {
    const page = pageMemory(preferences, scope);
    if (sessionId && !page.places.pending.size) page.state.set((was) => ({ ...was, front: sessionId }));
  });
}

function OverviewPage(props: ViewProps & Asked): ReactNode {
  const { target, focused, scope, projectId } = props;
  const shell = useShell();
  useOpenedOn({ scope, projectId }, target);
  const overview = useOverview({ scope, projectId });
  const context: PageContext = { shell, overview };
  const drawn = useRef<Arranged>(NOTHING_PLACED);
  const [paged, setPaged] = useState({ page: 0, pages: 1 });
  const onPaged = useCallback((page: number, pages: number): void => setPaged({ page, pages }), []);
  const front = frontOf(overview);
  const menus = useMenus(context);
  const search = useTypedSearch(context);
  const page: Page = { context, front, drawn, ...menus, search: search.open };
  useFront(overview, front, { target, focused });
  useOnScreen({ scope, projectId }, focused);
  useCommands(pageCommands(page));
  // While the search is written the field has the keys: no card and no key of the page takes them.
  const cardsFocused = focused && search.typed === null;
  useKeys(cardsFocused && !front.live, pageKeys(page));
  const drawing: Drawing = { page, focused: cardsFocused, groupOf: groupNames(overview) };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Head page={page} paged={paged} search={search} focused={focused} />
      <Body drawing={drawing} drawn={drawn} onPaged={onPaged} />
    </box>
  );
}

export function OverviewAll(props: ViewProps): ReactNode {
  return <OverviewPage {...props} scope="all" projectId={null} />;
}

export function OverviewCards(props: ViewProps): ReactNode {
  const projectId = props.target.projectId ?? '';
  return <OverviewPage {...props} key={projectId} scope={projectId} projectId={projectId} />;
}
