// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a page of the Session Overview remembers while the program runs, as the desktop's does: the card in front, the
// places the cards keep until a re-sort, the sessions that stay on it though they ended, and its search.
import type { Session } from '@axiboard/shared/remote/dto';
import { wasIntentionalExit } from '../../../../src/common/session-exit';
import type { Preferences } from '../../ui/preferences';
import { createStore, type Store } from '../../ui/store';
import { rekeyDocks, undockEverywhere } from './dock';

export interface PageSearch {
  readonly query: string;
  readonly ids: ReadonlySet<string>;
}

/** What is drawn again when it changes. */
export interface PageState {
  /** The key of the card, or of the row, in front. */
  readonly front: string | null;
  readonly maximized: string | null;
  readonly search: PageSearch | null;
  /** The sessions left out of the search. */
  readonly leftOut: ReadonlySet<string>;
  /** The groups that show every closed card. */
  readonly expanded: ReadonlySet<string>;
  /** Moves when what is written as drawn was changed from outside a draw, to draw the page anew. */
  readonly drawn: number;
}

/** What a draw writes and the next one reads. */
export interface PagePlaces {
  order: Map<string, string[]> | undefined;
  groups: string[] | undefined;
  /**
   * Whether the places were taken from the lists of before a start, and are to be taken anew once these are of now; false
   * also once the user has chosen a card. Null while none was taken.
   */
  early: boolean | null;
  /** The first line, or column, of a page that scrolls. */
  offset: number;
  /** The sessions shown live: one that dies keeps its card until the user takes it off (releaseEnded). */
  readonly held: Map<string, Session>;
  /** Started from the page: on top of their group. */
  readonly newIds: Set<string>;
  /** Started or resumed from the page and not running yet: in front, though no card may show them yet. */
  readonly pending: Set<string>;
}

export interface Page {
  readonly state: Store<PageState>;
  readonly places: PagePlaces;
}

const FIRST: PageState = { front: null, maximized: null, search: null, leftOut: new Set(), expanded: new Set(), drawn: 0 };

const kept = new WeakMap<Preferences, Map<string, Page>>();
/** The session in front of the page on screen, for the command that goes to it. */
const shown = new WeakMap<Preferences, string>();

const pagesOf = (preferences: Preferences): Map<string, Page> => {
  const known = kept.get(preferences) ?? new Map<string, Page>();
  kept.set(preferences, known);
  return known;
};

/** The memory of the page of a scope: 'all', or a project's id. */
export function pageMemory(preferences: Preferences, scope: string): Page {
  const pages = pagesOf(preferences);
  const page = pages.get(scope) ?? { state: createStore<PageState>(FIRST), places: { order: undefined, groups: undefined, early: null, offset: 0, held: new Map<string, Session>(), newIds: new Set<string>(), pending: new Set<string>() } };
  pages.set(scope, page);
  return page;
}

export const redraw = ({ state }: Page): void => state.set((was) => ({ ...was, drawn: was.drawn + 1 }));

/** Puts the cards in the chosen order again, from the first page. */
export function resort(page: Page): void {
  page.places.order = undefined;
  page.places.groups = undefined;
  page.places.offset = 0;
  redraw(page);
}

/** A session resumed from the page stays on it: in front, and a result of its search. Its card keeps its place. */
export function resumedOnPage(preferences: Preferences, scope: string, sessionId: string): void {
  const page = pageMemory(preferences, scope);
  page.places.pending.add(sessionId);
  page.state.set((was) => ({ ...was, front: sessionId, maximized: null, search: was.search ? { query: was.search.query, ids: new Set([...was.search.ids, sessionId]) } : null }));
}

/** A session started from the page: as a resumed one, and on top of its group. */
export function startedOnPage(preferences: Preferences, scope: string, sessionId: string): void {
  pageMemory(preferences, scope).places.newIds.add(sessionId);
  resumedOnPage(preferences, scope, sessionId);
}

/** Its card did not come: the front goes back to a card there is. */
export function awaitNoLonger(preferences: Preferences, sessionId: string): void {
  for (const page of pagesOf(preferences).values()) if (page.places.pending.delete(sessionId)) redraw(page);
}

/** The squad started from a page of cards stays on it, its lead in front. */
export function squadStarted(preferences: Preferences, scope: string, sessions: readonly string[]): void {
  // The last one said is the one in front.
  for (const sessionId of sessions.toReversed()) startedOnPage(preferences, scope, sessionId);
}

/** The sessions being restarted (the session's menu): their end is not for good. */
const restarting = new Set<string>();

export const isRestarting = (sessionId: string): boolean => restarting.has(sessionId);

/** Marks a session as being restarted, until the answered function is called. */
export function markRestarting(sessionId: string): () => void {
  restarting.add(sessionId);
  return () => {
    restarting.delete(sessionId);
  };
}

interface Exit {
  readonly exitCode: number | null;
  readonly signal: unknown;
  readonly userStopped: boolean;
}

/**
 * As the terminals of the desktop app: a session the user ended, or a plain terminal, leaves its card and its pane beside
 * the cards; one that died keeps them, with what it says.
 */
export function releaseEnded(preferences: Preferences, sessionId: string, exit: Exit): void {
  if (restarting.has(sessionId)) return;
  const intended = wasIntentionalExit(exit);
  for (const page of pagesOf(preferences).values()) {
    // One that ended before it was seen to run is awaited no longer.
    page.places.pending.delete(sessionId);
    const session = page.places.held.get(sessionId);
    // A CLI the user added that died keeps its card, as a session of any CLI does.
    if (!session || !(intended || (session.type === 'terminal' && !session.otherCli))) continue;
    page.places.held.delete(sessionId);
    undockEverywhere(preferences, sessionId);
    redraw(page);
  }
}

export const shownSession = (preferences: Preferences): string | undefined => shown.get(preferences);

/** The scope of the page of cards on screen. */
const onScreen = new WeakMap<Preferences, string>();

export const pageOnScreen = (preferences: Preferences): string | undefined => onScreen.get(preferences);

/** Whether the keyboard of the page on screen is on the side bar. */
const aside = new WeakMap<Preferences, boolean>();

export const pageIsAside = (preferences: Preferences): boolean => aside.get(preferences) === true;

export const putAside = (preferences: Preferences, is: boolean): void => {
  aside.set(preferences, is);
};

export function showPage(preferences: Preferences, scope: string | null): void {
  if (scope === null) onScreen.delete(preferences);
  else onScreen.set(preferences, scope);
}

export function showSession(preferences: Preferences, sessionId: string | null): void {
  if (sessionId) shown.set(preferences, sessionId);
  else shown.delete(preferences);
}

const renamed =
  (from: string, to: string) =>
  (id: string): string =>
    id === from ? to : id;

function rekeyState(was: PageState, from: string, to: string): PageState {
  const rename = renamed(from, to);
  const search = was.search ? { query: was.search.query, ids: new Set([...was.search.ids].map(rename)) } : null;
  return { ...was, front: was.front === from ? to : was.front, maximized: was.maximized === from ? to : was.maximized, leftOut: new Set([...was.leftOut].map(rename)), search };
}

function rekeyPlaces(places: PagePlaces, from: string, to: string): void {
  const rename = renamed(from, to);
  if (places.order) places.order = new Map([...places.order].map(([group, ids]) => [group, ids.map(rename)]));
  const session = places.held.get(from);
  if (session) {
    places.held.delete(from);
    places.held.set(to, { ...session, sessionId: to });
  }
  for (const ids of [places.newIds, places.pending]) if (ids.delete(from)) ids.add(to);
}

/** A session that got its real id, or a new one by a fork, keeps its card. */
export function rekeyPages(preferences: Preferences, from: string, to: string): void {
  rekeyDocks(preferences, from, to);
  for (const { state, places } of pagesOf(preferences).values()) {
    rekeyPlaces(places, from, to);
    state.set((was) => rekeyState(was, from, to));
  }
}
