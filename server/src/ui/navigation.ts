// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the interface is: a stack of places, the top one on screen.
import type { Navigation, ViewTarget } from './contract';
import { createStore, type Store } from './store';

export interface Place {
  readonly viewId: string;
  readonly target: ViewTarget;
  /** The key the view was drawn with (keyOf), when its target changed since: the view stays as it is. */
  readonly drawnAs?: string;
  /** A view opened it, not the user's own jump: escape undoes it. */
  readonly fromView?: boolean;
}

/** The place on screen and those under it, the oldest first: there is always one on screen. */
export interface Places {
  readonly top: Place;
  readonly under: readonly Place[];
}

/** The view on screen is drawn anew when this changes. */
export const keyOf = ({ viewId, target, drawnAs }: Place): string => drawnAs ?? [viewId, target.projectId, target.folder, target.sessionId].join('\n');

/** How many places Back remembers. */
export const PLACES = 50;

const samePlace = (a: Place, b: Place): boolean => a.viewId === b.viewId && a.target.projectId === b.target.projectId && a.target.folder === b.target.folder && a.target.sessionId === b.target.sessionId;

/** Opens a place: one that is open already comes to the top, with what it is now asked to show first. */
export function openPlace({ top, under }: Places, place: Place): Places {
  const all = [...under, top];
  const drawnAs = all.find((one) => samePlace(one, place))?.drawnAs;
  const others = all.filter((one) => !samePlace(one, place));
  // The view on screen opened again, with something else to show first, is still there the way it was.
  const fromView = samePlace(top, place) ? top.fromView : place.fromView;
  const flags = { ...(drawnAs ? { drawnAs } : {}), ...(fromView ? { fromView } : {}) };
  const opened = drawnAs || fromView !== place.fromView ? { viewId: place.viewId, target: place.target, ...flags } : place;
  return { top: opened, under: others.slice(-(PLACES - 1)) };
}

/** Back to the place before; the first one stays. */
export function closePlace(places: Places): Places {
  const top = places.under.at(-1);
  return top ? { top, under: places.under.slice(0, -1) } : places;
}

/** The views that are a session itself. */
const SESSION_VIEWS: ReadonlySet<string> = new Set(['terminal.live', 'sessions.chat']);

/** Takes the views of a session that is gone out of the history; with none left under them, the start page. */
function forgetSession({ top, under }: Places, sessionId: string): Places {
  const stays = ({ viewId, target }: Place): boolean => target.sessionId !== sessionId || !SESSION_VIEWS.has(viewId);
  const kept = under.filter(stays);
  if (stays(top)) return kept.length === under.length ? { top, under } : { top, under: kept };
  const before = kept.at(-1) ?? { viewId: 'sessions.start', target: {} };
  return { top: before, under: kept.slice(0, -1) };
}

/** A session that got its real id, or a new one by a fork, keeps its places. */
export function renameSession(places: Places, from: string, to: string): Places {
  const renamed = (place: Place): Place => (place.target.sessionId === from ? { ...place, drawnAs: keyOf(place), target: { ...place.target, sessionId: to } } : place);
  if (![...places.under, places.top].some((place) => place.target.sessionId === from)) return places;
  return { top: renamed(places.top), under: places.under.map(renamed) };
}

export interface NavigationHost {
  /** What the views get. */
  readonly navigation: Navigation;
  /** The user's own way elsewhere: the side bar, the palette, a tab. */
  readonly jump: (viewId: string, target: ViewTarget) => void;
  readonly places: Store<Places>;
}

/** A new session or squad asked for from a page of cards comes back to it once it has started, as on the desktop. */
function fromCards(top: Place, place: Place): Place {
  const { focusOn } = place.target;
  const form = place.viewId === 'sessions.new' || place.viewId === 'sessions.squad';
  if (!form || !top.viewId.startsWith('session-overview.') || focusOn?.['stay'] !== undefined) return place;
  const stay = top.viewId === 'session-overview.cards' ? String(top.target.projectId) : 'all';
  return { ...place, target: { ...place.target, focusOn: { ...focusOn, stay } } };
}

/** `guard` runs a move that takes the view off the screen, at once or after asking (unsaved.ts). */
export function createNavigationHost(first: Place, guard: (go: () => void) => void = (go) => go()): NavigationHost {
  const places = createStore<Places>({ top: first, under: [] });
  const move = (next: (was: Places) => Places): void => {
    const now = places.get();
    const made = next(now);
    // The view on screen stays when the place is the same: nothing of it is left.
    if (made === now || samePlace(made.top, now.top)) places.set(() => made);
    else guard(() => places.set(next));
  };
  const open = (place: Place): void => move((was) => openPlace(was, fromCards(was.top, place)));
  return {
    places,
    jump: (viewId, target) => open({ viewId, target }),
    navigation: {
      open: (viewId, target) => open({ viewId, target, fromView: true }),
      close: () => move(closePlace),
      forget: (sessionId) => move((was) => forgetSession(was, sessionId)),
      // The view stays, so nothing of it is left and nothing is asked.
      follow: (target) => places.set(({ top, under }) => ({ top: { ...top, drawnAs: keyOf(top), target }, under })),
    },
  };
}
